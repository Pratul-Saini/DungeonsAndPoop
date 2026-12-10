import {
  addToChronicle,
  currentLocation,
  describeChanges,
  type AdventureEvent,
  type AdventureState,
  type NarratorToolCall,
} from './adventure.ts';
import { characterSheet, type Character, type StatusEffect } from './character.ts';
import { addItem, CHARACTER, enemyStats, type Enemy } from './content.ts';
import { consume } from './directCommands.ts';
import {
  abilityRules,
  attributeModifier,
  BALANCE,
  DAMAGE_OVER_TIME,
  DIFFICULTIES,
  ENEMY_TYPES,
  STATUS_EFFECTS,
  type AbilityRules,
  type AbilityTarget,
  type ConsumableTypeName,
  type Difficulty,
  type EnemyBehaviour,
  type EnemyTypeName,
  type StatusEffectName,
} from './rulebook.ts';
import { succeeded, type RolledSkillCheck, type SkillCheck } from './skillCheck.ts';

export const ENEMY_STATES = ['active', 'defeated', 'fled'] as const;
export type EnemyState = (typeof ENEMY_STATES)[number];
export const COMBAT_OUTCOMES = ['victory', 'defeat', 'escape'] as const;
export type CombatOutcome = (typeof COMBAT_OUTCOMES)[number];

// Health lives on the world's Enemies, so a wounded one stays wounded after the Combat; status effects last only the Combat.
export interface Combat {
  // Rounds resolved so far.
  round: number;
  enemies: { id: string; state: EnemyState; statusEffects?: StatusEffect[] }[];
  // Kept until the next Player Action, so the outcome panel can show it.
  outcome?: CombatOutcome;
  rewards?: string[];
}

export type CombatChoice =
  | { type: 'attack'; targetId: string }
  | { type: 'defend' }
  | { type: 'ability'; ability: string; targetId?: string }
  | { type: 'consumable'; item: string }
  | { type: 'flee' };

// The Character's turn as resolved: fleeing and custom actions carry their rolled Skill Check.
export type CharacterAction =
  | Exclude<CombatChoice, { type: 'flee' }>
  | { type: 'flee'; check: RolledSkillCheck }
  | { type: 'custom'; check: RolledSkillCheck };

export interface Turn {
  id: string;
  name: string;
  initiative: number;
  isCharacter: boolean;
}

export interface CombatantView {
  id: string;
  name: string;
  description: string;
  type: EnemyTypeName;
  behaviour: EnemyBehaviour;
  level: number;
  health: number;
  maxHealth: number;
  attackDamage: number;
  state: EnemyState;
  statusEffects: StatusEffect[];
}

export interface CombatView {
  round: number;
  outcome?: CombatOutcome;
  rewards: string[];
  enemies: CombatantView[];
  turnOrder: Turn[];
  abilities: { name: string; description: string; cost: number; target: AbilityTarget; affordable: boolean }[];
  consumables: { name: string; type: ConsumableTypeName; quantity: number; usable: boolean }[];
  fleeDifficulty: Difficulty;
}

export interface ResolvedRound {
  state: AdventureState;
  round: number;
  // The ruled ledger of the Round, one line per deed.
  results: string[];
  outcome?: CombatOutcome;
}

type StartCombatCall = Extract<NarratorToolCall, { tool: 'start_combat' }>;

export const inCombat = (state: AdventureState): boolean => !!state.combat && !state.combat.outcome;

// Checks one action's calls in order, so an Enemy created earlier in it can be fought.
export function startCombatErrors(state: AdventureState, toolCalls: NarratorToolCall[]): string[] {
  const starts = toolCalls.filter((c): c is StartCombatCall => c.tool === 'start_combat');
  if (!starts.length) return [];
  const errors: string[] = [];
  if (starts.length > 1) errors.push('Start at most one Combat per Player Action.');
  if (inCombat(state)) errors.push('A Combat is already under way.');
  let { locationId } = state;
  const enemies = new Map(state.world.enemies.map((e) => [e.id, { locationId: e.locationId, alive: e.health > 0 }]));
  for (const call of toolCalls) {
    if (call.tool === 'move_to') locationId = call.locationId;
    if (call.tool === 'create_entity' && call.entity.kind === 'enemy')
      enemies.set(call.entity.id, { locationId, alive: true });
    if (call.tool !== 'start_combat') continue;
    if (!call.enemyIds.length) errors.push('start_combat needs at least one Enemy id.');
    for (const id of new Set(call.enemyIds)) {
      const enemy = enemies.get(id);
      if (!enemy) errors.push(`There is no Enemy "${id}"; create it with create_entity before start_combat.`);
      else if (enemy.locationId !== locationId) errors.push(`The Enemy "${id}" is not here.`);
      else if (!enemy.alive) errors.push(`The Enemy "${id}" has already been defeated.`);
    }
  }
  return errors;
}

// Assumes the call passed startCombatErrors.
export function startCombat(
  state: AdventureState,
  call: StartCombatCall,
): { state: AdventureState; events: AdventureEvent[] } {
  const ids = [...new Set(call.enemyIds)];
  const names = ids.map((id) => enemy(state, id).name);
  const combat: Combat = { round: 0, enemies: ids.map((id) => ({ id, state: 'active', statusEffects: [] })) };
  const started = addToChronicle(
    { ...state, combat },
    `Combat began against ${list(names)} at ${currentLocation(state).name}.`,
  );
  return { state: started, events: [{ type: 'combatStarted', enemies: names }] };
}

// A custom Combat action takes the Character's turn, so it must be a Skill Check against an Enemy in the Combat.
// Messages are fed back to the Narrator on a retry.
export function customCombatActionErrors(
  state: AdventureState,
  classification: string | undefined,
  toolCalls: NarratorToolCall[],
): string[] {
  if (!inCombat(state) || classification === 'impossible') return [];
  const errors: string[] = [];
  if (classification === 'guaranteed')
    errors.push('In Combat a custom action is uncertain: request a Skill Check against the Enemy it targets.');
  const others = toolCalls.filter((c) => c.tool !== 'request_skill_check' && c.tool !== 'propose_consequence');
  if (others.length)
    errors.push(
      `In Combat only request_skill_check and propose_consequence apply; drop ${[...new Set(others.map((c) => c.tool))].join(', ')}.`,
    );
  for (const call of toolCalls) {
    if (call.tool === 'request_skill_check' && !isActive(state, call.targetId)) {
      errors.push(
        `A custom Combat action targets an Enemy still in the Combat (${activeEnemies(state)
          .map((e) => `"${e.id}"`)
          .join(', ')}).`,
      );
    }
  }
  return errors;
}

// Messages are shown to the Player as they are.
export function combatChoiceErrors(state: AdventureState, choice: CombatChoice): string[] {
  if (!inCombat(state)) return ['There is no Combat under way.'];
  const { character } = state;
  switch (choice.type) {
    case 'attack':
      return isActive(state, choice.targetId) ? [] : [`"${choice.targetId}" is not an Enemy still in the Combat.`];
    case 'ability': {
      const rules = knownAbility(character, choice.ability);
      if (!rules) return [`${character.name} has no ability "${choice.ability}".`];
      if (rules.cost > character.resourcePoints)
        return [
          `${rules.name} costs ${rules.cost} ${character.resource}; ${character.name} has ${character.resourcePoints}.`,
        ];
      if (rules.target === 'enemy' && !(choice.targetId && isActive(state, choice.targetId)))
        return [`Choose an Enemy still in the Combat for ${rules.name}.`];
      return [];
    }
    case 'consumable': {
      const item = character.inventory.find((i) => i.name === choice.item);
      if (!item) return [`${character.name} has no ${choice.item}.`];
      const used = consume(character, item);
      return typeof used === 'string' ? [used] : [];
    }
    case 'defend':
    case 'flee':
      return [];
  }
}

export function describeCombatChoice(state: AdventureState, choice: CombatChoice): string {
  switch (choice.type) {
    case 'attack':
      return `Attack ${enemy(state, choice.targetId).name}`;
    case 'defend':
      return 'Defend';
    case 'ability':
      return choice.targetId && abilityRules(choice.ability)?.target === 'enemy'
        ? `${choice.ability} ${enemy(state, choice.targetId).name}`
        : choice.ability;
    case 'consumable':
      return `Use ${choice.item}`;
    case 'flee':
      return 'Flee';
  }
}

// Set by the encounter: the strongest Enemy still standing against the Character's level.
export function fleeDifficulty(state: AdventureState): Difficulty {
  const highest = Math.max(...activeEnemies(state).map(({ id }) => enemy(state, id).level));
  const { level } = state.character;
  return highest > level ? 'Hard' : highest < level ? 'Easy' : 'Moderate';
}

export function fleeCheck(state: AdventureState): SkillCheck {
  const difficulty = fleeDifficulty(state);
  return {
    targetId: 'the Combat',
    attribute: 'Dexterity',
    difficulty,
    threshold: DIFFICULTIES[difficulty],
    attributeModifier: attributeModifier(state.character.attributes.Dexterity),
    situationalModifier: 0,
    reason: 'Fleeing the Combat',
  };
}

// Higher initiative acts first; ties go to the higher Dexterity, then to the Character.
export function turnOrder(state: AdventureState): Turn[] {
  const { character } = state;
  const slowed = (id: string) => strengthOf(effectsOf(state, id), 'Slowed') ?? 0;
  const turns = [
    {
      id: CHARACTER,
      name: character.name,
      initiative: characterSheet(character).initiative - slowed(CHARACTER),
      dexterity: character.attributes.Dexterity,
      isCharacter: true,
    },
    ...activeEnemies(state).map(({ id }) => {
      const { name } = enemy(state, id);
      const { initiative, dexterity } = enemyStats(enemy(state, id));
      return { id, name, initiative: initiative - slowed(id), dexterity, isCharacter: false };
    }),
  ];
  turns.sort(
    (a, b) => b.initiative - a.initiative || b.dexterity - a.dexterity || Number(b.isCharacter) - Number(a.isCharacter),
  );
  return turns.map(({ dexterity: _, ...turn }) => turn);
}

export function combatView(state: AdventureState): CombatView | undefined {
  const { combat, character } = state;
  if (!combat) return undefined;
  return {
    round: combat.round,
    ...(combat.outcome && { outcome: combat.outcome }),
    rewards: combat.rewards ?? [],
    enemies: combat.enemies.map(({ id, state: enemyState, statusEffects = [] }) => {
      const { name, description, type, level, health } = enemy(state, id);
      const { behaviour, maxHealth, attackDamage } = enemyStats({ type, level });
      return {
        id,
        name,
        description,
        type,
        behaviour,
        level,
        health,
        maxHealth,
        attackDamage,
        state: enemyState,
        statusEffects,
      };
    }),
    turnOrder: combat.outcome ? [] : turnOrder(state),
    abilities: character.abilities.flatMap(({ name }) => {
      const rules = abilityRules(name);
      if (!rules) return [];
      const { description, cost, target } = rules;
      return [{ name, description, cost, target, affordable: cost <= character.resourcePoints }];
    }),
    consumables: character.inventory.flatMap((item) =>
      item.kind === 'consumable'
        ? [
            {
              name: item.name,
              type: item.type,
              quantity: item.quantity,
              usable: typeof consume(character, item) !== 'string',
            },
          ]
        : [],
    ),
    fleeDifficulty: combat.outcome ? 'Moderate' : fleeDifficulty(state),
  };
}

// The sheet's attack damage already carries base × scaling, so only the Round's modifier and defence remain.
// A modifier of 0 blocks the blow outright.
export function combatDamage(attackDamage: number, modifier: number, defence: number): number {
  if (modifier === 0) return 0;
  const scaled = Math.floor((attackDamage * Math.round(modifier * 100)) / 100);
  return Math.max(BALANCE.combat.minDamage, scaled - defence);
}

// Deterministic: the same state and action always resolve the same Round. Assumes combatChoiceErrors passed.
export function resolveRound(before: AdventureState, action: CharacterAction): ResolvedRound {
  const results: string[] = [];
  let state = before;
  // Everyone braces at the start of the Round, so a defence covers the whole of it.
  const defending = new Set<string>(action.type === 'defend' ? [CHARACTER] : []);
  for (const { id } of activeEnemies(before)) {
    if (stunned(before, id)) continue;
    const { behaviour } = enemyStats(enemy(before, id));
    if (
      (behaviour === 'defensive' && badlyHurt(enemy(before, id))) ||
      (behaviour === 'intelligent' && action.type === 'defend')
    )
      defending.add(id);
  }
  const selfAbility = action.type === 'ability' ? knownAbility(before.character, action.ability) : undefined;
  if (selfAbility?.target === 'self' && !stunned(before, CHARACTER))
    state = afflict(spend(state, selfAbility), CHARACTER, selfAbility.effect!);

  let escape: 'now' | 'atRoundEnd' | undefined;
  for (const turn of turnOrder(before)) {
    if (state.character.health <= 0 || !activeEnemies(state).length || escape === 'now') break;
    if (turn.isCharacter) ({ state, escape } = characterTurn(state, action, defending, results));
    else if (isActive(state, turn.id)) state = enemyTurn(state, turn.id, defending, results);
  }
  if (escape !== 'now') state = endRound(state, results);

  const round = before.combat!.round + 1;
  state = { ...state, combat: { ...state.combat!, round } };
  if (state.character.health <= 0) return { state: endInDefeat(state), round, results, outcome: 'defeat' };
  if (!activeEnemies(state).length) return { state: endInVictory(state), round, results, outcome: 'victory' };
  if (escape) return { state: endInEscape(state), round, results, outcome: 'escape' };
  return { state, round, results };
}

type CharacterTurn = { state: AdventureState; escape?: 'now' | 'atRoundEnd' };

function characterTurn(
  state: AdventureState,
  action: CharacterAction,
  defending: Set<string>,
  results: string[],
): CharacterTurn {
  const { name } = state.character;
  if (stunned(state, CHARACTER)) {
    results.push(`${name} is stunned and loses the turn.`);
    return { state: removeEffect(state, CHARACTER, 'Stunned') };
  }
  switch (action.type) {
    case 'defend':
      results.push(`${name} defends.`);
      return { state };
    case 'attack': {
      const targetId = standingTarget(state, action.targetId);
      return { state: strike(state, targetId, defending, results, { verb: 'hits', modifier: 1 }) };
    }
    case 'ability': {
      const rules = knownAbility(state.character, action.ability)!;
      if (rules.target === 'self') {
        results.push(`${name} uses ${rules.name}.`);
        return { state };
      }
      let next = spend(state, rules);
      const targets =
        rules.target === 'enemy' ? [standingTarget(next, action.targetId!)] : activeEnemies(next).map((e) => e.id);
      for (const targetId of targets) {
        const { damage, effect } = rules;
        const vulnerable = !!effectsOf(next, targetId).length || badlyHurt(enemy(next, targetId));
        const modifier = (vulnerable && damage!.vulnerableModifier) || damage!.modifier;
        next = strike(next, targetId, defending, results, {
          verb: `uses ${rules.name} on`,
          modifier,
          defence: damage!.defence,
        });
        if (effect && isActive(next, targetId)) next = afflict(next, targetId, effect, results);
      }
      return { state: next };
    }
    case 'consumable': {
      const before = state.character;
      const after = consume(
        before,
        before.inventory.find((i) => i.name === action.item)!,
      ) as Character;
      results.push(`${name} uses ${action.item} (${describeChanges(before, after).join(', ')}).`);
      return { state: { ...state, character: after } };
    }
    case 'flee': {
      const { degree } = action.check;
      if (!succeeded(action.check)) {
        results.push(`${name} tries to flee, but is cut off (${degree}).`);
        return { state };
      }
      // A Partial Success escapes at a cost: the Enemies still take their turns first.
      if (degree === 'Partial Success') {
        results.push(`${name} breaks away, but not before the Enemies strike (${degree}).`);
        return { state, escape: 'atRoundEnd' };
      }
      results.push(`${name} escapes the Combat (${degree}).`);
      return { state, escape: 'now' };
    }
    case 'custom': {
      const { check } = action;
      const modifier = (BALANCE.combat.customAction as Partial<Record<string, number>>)[check.degree];
      if (!modifier) {
        results.push(`${name}'s gambit comes to nothing (${check.degree}).`);
        return { state };
      }
      const targetId = standingTarget(state, check.targetId);
      return {
        state: strike(state, targetId, defending, results, { verb: `'s gambit (${check.degree}) hits`, modifier }),
      };
    }
  }
}

function enemyTurn(state: AdventureState, id: string, defending: Set<string>, results: string[]): AdventureState {
  const self = enemy(state, id);
  const stats = enemyStats(self);
  if (stunned(state, id)) {
    results.push(`${self.name} is stunned and loses its turn.`);
    return removeEffect(state, id, 'Stunned');
  }
  if (defending.has(id)) {
    results.push(`${self.name} guards.`);
    return state;
  }
  if (stats.behaviour === 'cowardly' && badlyHurt(self)) {
    results.push(`${self.name} flees.`);
    return setEnemyState(state, id, 'fled');
  }
  if (stats.behaviour === 'support') {
    const ally = mostWounded(state, id);
    if (ally) {
      const allyMax = enemyStats(ally).maxHealth;
      const health = Math.min(allyMax, ally.health + stats.attackDamage);
      results.push(`${self.name} mends ${ally.name} for ${health - ally.health} (${ally.health} → ${health}).`);
      return updateEnemy(state, ally.id, { health });
    }
  }
  const { character } = state;
  const guarded = defending.has(CHARACTER);
  const modifier = (guarded ? BALANCE.combat.defend : 1) * damageDealtBy(state, id) * damageTakenBy(state, CHARACTER);
  const dealt = combatDamage(stats.attackDamage, modifier, characterSheet(character).physicalDefense);
  if (!dealt) {
    results.push(`${character.name} evades ${self.name}.`);
    return state;
  }
  const health = Math.max(0, character.health - dealt);
  results.push(
    `${self.name} hits ${character.name}${guarded ? ' through a raised guard' : ''} for ${dealt} (${character.health} → ${health}).`,
  );
  const hit = { ...state, character: { ...character, health } };
  const { inflicts } = ENEMY_TYPES[self.type];
  return inflicts && health > 0 ? afflict(hit, CHARACTER, { name: inflicts }, results) : hit;
}

interface Blow {
  verb: string;
  modifier: number;
  defence?: 'physical' | 'magical';
}

function strike(
  state: AdventureState,
  targetId: string,
  defending: Set<string>,
  results: string[],
  { verb, modifier, defence = 'physical' }: Blow,
): AdventureState {
  const { name } = state.character;
  const target = enemy(state, targetId);
  const stats = enemyStats(target);
  const guarded = defending.has(targetId);
  const total =
    modifier * (guarded ? BALANCE.combat.defend : 1) * damageDealtBy(state, CHARACTER) * damageTakenBy(state, targetId);
  const dealt = combatDamage(
    characterSheet(state.character).attackDamage,
    total,
    defence === 'magical' ? stats.magicalDefense : stats.physicalDefense,
  );
  const health = Math.max(0, target.health - dealt);
  const space = verb.startsWith("'") ? '' : ' ';
  results.push(
    `${name}${space}${verb} ${target.name}${guarded ? ' through its guard' : ''} for ${dealt} (${target.health} → ${health}).`,
  );
  const next = updateEnemy(state, targetId, { health });
  return health === 0 ? defeat(next, targetId, results) : next;
}

// Damage over time lands, then every effect but Stunned counts down; Stunned ends with the turn it costs.
function endRound(state: AdventureState, results: string[]): AdventureState {
  let next = state;
  for (const id of [CHARACTER, ...activeEnemies(state).map((e) => e.id)]) {
    for (const effect of effectsOf(next, id).filter((e) => DAMAGE_OVER_TIME.includes(e.name))) {
      const before = healthOf(next, id);
      if (before <= 0) break;
      const health = Math.max(0, before - effect.strength);
      results.push(`${nameOf(next, id)} suffers ${effect.name} for ${before - health} (${before} → ${health}).`);
      next =
        id === CHARACTER ? { ...next, character: { ...next.character, health } } : updateEnemy(next, id, { health });
      if (health === 0 && id !== CHARACTER) next = defeat(next, id, results);
    }
    if (id !== CHARACTER && !isActive(next, id)) continue;
    const remaining = effectsOf(next, id).flatMap((e) =>
      e.name === 'Stunned' ? [e] : e.roundsLeft > 1 ? [{ ...e, roundsLeft: e.roundsLeft - 1 }] : [],
    );
    for (const e of effectsOf(next, id))
      if (!remaining.some((r) => r.name === e.name)) results.push(`${nameOf(next, id)} is no longer ${e.name}.`);
    next = setEffects(next, id, remaining);
  }
  return next;
}

function afflict(
  state: AdventureState,
  id: string,
  effect: NonNullable<AbilityRules['effect']>,
  results?: string[],
): AdventureState {
  const rules = STATUS_EFFECTS[effect.name];
  const added: StatusEffect = {
    name: effect.name,
    strength: effect.strength ?? rules.strength,
    roundsLeft: effect.rounds ?? rules.rounds,
  };
  // Suffering an effect again renews it rather than stacking it.
  const effects = [...effectsOf(state, id).filter((e) => e.name !== effect.name), added];
  results?.push(`${nameOf(state, id)} is ${effect.name}.`);
  return setEffects(state, id, effects);
}

function spend(state: AdventureState, { cost }: AbilityRules): AdventureState {
  return { ...state, character: { ...state.character, resourcePoints: state.character.resourcePoints - cost } };
}

function defeat(state: AdventureState, id: string, results: string[]): AdventureState {
  results.push(`${enemy(state, id).name} is defeated.`);
  return setEnemyState(state, id, 'defeated');
}

// By share of health, so a big ally with a scratch never outranks a small one near death.
function mostWounded(state: AdventureState, healerId: string): Enemy | undefined {
  const share = (e: Enemy) => e.health / enemyStats(e).maxHealth;
  return activeEnemies(state)
    .map(({ id }) => enemy(state, id))
    .filter((e) => e.id !== healerId && share(e) < 1)
    .sort((a, b) => share(a) - share(b))[0];
}

function endInVictory(state: AdventureState): AdventureState {
  const combat = state.combat!;
  const defeated = combat.enemies.filter((e) => e.state === 'defeated').map(({ id }) => enemy(state, id));
  const fled = combat.enemies.filter((e) => e.state === 'fled').map(({ id }) => enemy(state, id));
  const { xpPerEnemyLevel, crownsPerEnemyLevel } = BALANCE.combat;
  const levels = defeated.reduce((sum, e) => sum + e.level, 0);
  const drops = defeated.flatMap((e) => {
    const drop = ENEMY_TYPES[e.type].drop;
    return drop ? [drop] : [];
  });
  const before = state.character;
  const character = {
    ...before,
    xp: before.xp + levels * xpPerEnemyLevel,
    crowns: before.crowns + levels * crownsPerEnemyLevel,
    inventory: drops.reduce(
      (inventory, type) => addItem(inventory, { name: type, kind: 'consumable', type, quantity: 1 }),
      before.inventory,
    ),
  };
  const rewards = [...describeChanges(before, character), ...drops.map((d) => `Took ${d}`)];
  const here = currentLocation(state).name;
  const chronicle = [
    defeated.length && `Defeated ${list(defeated.map((e) => e.name))} at ${here}.`,
    fled.length && `${list(fled.map((e) => e.name))} fled from ${state.character.name} at ${here}.`,
  ].filter((entry): entry is string => !!entry);
  const won = chronicle.reduce(addToChronicle, { ...state, character: { ...character, statusEffects: [] } });
  return { ...won, combat: { ...combat, outcome: 'victory', rewards } };
}

function endInEscape(state: AdventureState): AdventureState {
  const foes = activeEnemies(state).map(({ id }) => enemy(state, id).name);
  const escaped = addToChronicle(
    state,
    `${state.character.name} fled from ${list(foes)} at ${currentLocation(state).name}.`,
  );
  return {
    ...escaped,
    character: { ...escaped.character, statusEffects: [] },
    combat: { ...state.combat!, outcome: 'escape' },
  };
}

function endInDefeat(state: AdventureState): AdventureState {
  const victors = activeEnemies(state).map(({ id }) => enemy(state, id).name);
  const fallen = addToChronicle(
    state,
    `${state.character.name} fell in Combat against ${list(victors)} at ${currentLocation(state).name}.`,
  );
  return {
    ...fallen,
    character: { ...fallen.character, statusEffects: [] },
    combat: { ...state.combat!, outcome: 'defeat' },
    ending: 'Defeat',
  };
}

function knownAbility(character: Character, name: string): AbilityRules | undefined {
  return character.abilities.some((a) => a.name === name) ? abilityRules(name) : undefined;
}

// A target that fell or fled before the Character's turn gives way to the next one standing.
const standingTarget = (state: AdventureState, id: string) => (isActive(state, id) ? id : activeEnemies(state)[0]!.id);

const badlyHurt = (e: Enemy) => e.health <= enemyStats(e).maxHealth * BALANCE.combat.retreatAt;

const strengthOf = (effects: StatusEffect[], name: StatusEffectName) => effects.find((e) => e.name === name)?.strength;

const stunned = (state: AdventureState, id: string) => strengthOf(effectsOf(state, id), 'Stunned') !== undefined;

const damageDealtBy = (state: AdventureState, id: string) => strengthOf(effectsOf(state, id), 'Weakened') ?? 1;

const damageTakenBy = (state: AdventureState, id: string) => strengthOf(effectsOf(state, id), 'Protected') ?? 1;

const activeEnemies = (state: AdventureState) => (state.combat?.enemies ?? []).filter((e) => e.state === 'active');

const isActive = (state: AdventureState, id: string) => activeEnemies(state).some((e) => e.id === id);

const enemy = (state: AdventureState, id: string): Enemy => state.world.enemies.find((e) => e.id === id)!;

const nameOf = (state: AdventureState, id: string) => (id === CHARACTER ? state.character.name : enemy(state, id).name);

const healthOf = (state: AdventureState, id: string) =>
  id === CHARACTER ? state.character.health : enemy(state, id).health;

function effectsOf(state: AdventureState, id: string): StatusEffect[] {
  if (id === CHARACTER) return state.character.statusEffects;
  return state.combat?.enemies.find((e) => e.id === id)?.statusEffects ?? [];
}

function setEffects(state: AdventureState, id: string, statusEffects: StatusEffect[]): AdventureState {
  if (id === CHARACTER) return { ...state, character: { ...state.character, statusEffects } };
  const enemies = state.combat!.enemies.map((e) => (e.id === id ? { ...e, statusEffects } : e));
  return { ...state, combat: { ...state.combat!, enemies } };
}

const removeEffect = (state: AdventureState, id: string, name: StatusEffectName) =>
  setEffects(
    state,
    id,
    effectsOf(state, id).filter((e) => e.name !== name),
  );

function updateEnemy(state: AdventureState, id: string, change: Partial<Enemy>): AdventureState {
  const enemies = state.world.enemies.map((e) => (e.id === id ? { ...e, ...change } : e));
  return { ...state, world: { ...state.world, enemies } };
}

function setEnemyState(state: AdventureState, id: string, enemyState: EnemyState): AdventureState {
  const enemies = state.combat!.enemies.map((e) => (e.id === id ? { ...e, state: enemyState } : e));
  return { ...state, combat: { ...state.combat!, enemies } };
}

function list(names: string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? 'no one');
}
