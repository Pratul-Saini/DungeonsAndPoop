import { addToChronicle, currentLocation, describeChanges, type AdventureEvent, type AdventureState, type NarratorToolCall } from './adventure.ts';
import { characterSheet } from './character.ts';
import { addItem, CHARACTER, enemyStats, type Enemy } from './content.ts';
import { BALANCE, ENEMY_TYPES, type EnemyBehaviour, type EnemyTypeName } from './rulebook.ts';

export const ENEMY_STATES = ['active', 'defeated', 'fled'] as const;
export type EnemyState = (typeof ENEMY_STATES)[number];
export type CombatOutcome = 'victory' | 'defeat';

// Health lives on the world's Enemies, so a wounded one stays wounded after the Combat.
export interface Combat {
  // Rounds resolved so far.
  round: number;
  enemies: { id: string; state: EnemyState }[];
  // Kept until the next Player Action, so the outcome panel can show it.
  outcome?: CombatOutcome;
  rewards?: string[];
}

export type CombatChoice = { type: 'attack'; targetId: string } | { type: 'defend' };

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
}

export interface CombatView {
  round: number;
  outcome?: CombatOutcome;
  rewards: string[];
  enemies: CombatantView[];
  turnOrder: Turn[];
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
    if (call.tool === 'create_entity' && call.entity.kind === 'enemy') enemies.set(call.entity.id, { locationId, alive: true });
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
export function startCombat(state: AdventureState, call: StartCombatCall): { state: AdventureState; events: AdventureEvent[] } {
  const ids = [...new Set(call.enemyIds)];
  const names = ids.map((id) => enemy(state, id).name);
  const combat: Combat = { round: 0, enemies: ids.map((id) => ({ id, state: 'active' })) };
  const started = addToChronicle({ ...state, combat }, `Combat began against ${list(names)} at ${currentLocation(state).name}.`);
  return { state: started, events: [{ type: 'combatStarted', enemies: names }] };
}

// Messages are shown to the Player as they are.
export function combatChoiceErrors(state: AdventureState, choice: CombatChoice): string[] {
  if (!inCombat(state)) return ['There is no Combat under way.'];
  if (choice.type === 'attack' && !isActive(state, choice.targetId)) return [`"${choice.targetId}" is not an Enemy still in the Combat.`];
  return [];
}

export function describeCombatChoice(state: AdventureState, choice: CombatChoice): string {
  return choice.type === 'defend' ? 'Defend' : `Attack ${enemy(state, choice.targetId).name}`;
}

// Higher initiative acts first; ties go to the higher Dexterity, then to the Character.
export function turnOrder(state: AdventureState): Turn[] {
  const { character } = state;
  const turns = [
    { id: CHARACTER, name: character.name, initiative: characterSheet(character).initiative, dexterity: character.attributes.Dexterity, isCharacter: true },
    ...(state.combat?.enemies ?? [])
      .filter((e) => e.state === 'active')
      .map(({ id }) => {
        const { name } = enemy(state, id);
        const { initiative, dexterity } = enemyStats(enemy(state, id));
        return { id, name, initiative, dexterity, isCharacter: false };
      }),
  ];
  turns.sort((a, b) => b.initiative - a.initiative || b.dexterity - a.dexterity || Number(b.isCharacter) - Number(a.isCharacter));
  return turns.map(({ dexterity: _, ...turn }) => turn);
}

export function combatView(state: AdventureState): CombatView | undefined {
  const { combat } = state;
  if (!combat) return undefined;
  return {
    round: combat.round,
    ...(combat.outcome && { outcome: combat.outcome }),
    rewards: combat.rewards ?? [],
    enemies: combat.enemies.map(({ id, state: enemyState }) => {
      const { name, description, type, level, health } = enemy(state, id);
      const { behaviour, maxHealth, attackDamage } = enemyStats({ type, level });
      return { id, name, description, type, behaviour, level, health, maxHealth, attackDamage, state: enemyState };
    }),
    turnOrder: combat.outcome ? [] : turnOrder(state),
  };
}

// The sheet's attack damage already carries base × scaling, so only the Round's modifier and defence remain.
export function combatDamage(attackDamage: number, modifier: number, defence: number): number {
  const scaled = Math.floor((attackDamage * Math.round(modifier * 100)) / 100);
  return Math.max(BALANCE.combat.minDamage, scaled - defence);
}

// Deterministic: the same state and choice always resolve the same Round. Assumes combatChoiceErrors passed.
export function resolveRound(before: AdventureState, choice: CombatChoice): ResolvedRound {
  const results: string[] = [];
  // Everyone braces at the start of the Round, so a defence covers the whole of it.
  const defending = new Set<string>(choice.type === 'defend' ? [CHARACTER] : []);
  for (const { id } of activeEnemies(before)) {
    const { behaviour } = enemyStats(enemy(before, id));
    if ((behaviour === 'defensive' && badlyHurt(enemy(before, id))) || (behaviour === 'intelligent' && choice.type === 'defend')) defending.add(id);
  }

  let state = before;
  for (const turn of turnOrder(before)) {
    if (state.character.health <= 0 || !activeEnemies(state).length) break;
    if (turn.isCharacter) state = characterTurn(state, choice, defending, results);
    else if (isActive(state, turn.id)) state = enemyTurn(state, turn.id, defending, results);
  }

  const round = before.combat!.round + 1;
  state = { ...state, combat: { ...state.combat!, round } };
  if (state.character.health <= 0) return { ...endInDefeat(state), round, results, outcome: 'defeat' };
  if (!activeEnemies(state).length) return { state: endInVictory(state), round, results, outcome: 'victory' };
  return { state, round, results };
}

function characterTurn(state: AdventureState, choice: CombatChoice, defending: Set<string>, results: string[]): AdventureState {
  const { name } = state.character;
  if (choice.type === 'defend') {
    results.push(`${name} defends.`);
    return state;
  }
  // A target that fled before the Character's turn gives way to the next one standing.
  const targetId = isActive(state, choice.targetId) ? choice.targetId : activeEnemies(state)[0]!.id;
  const target = enemy(state, targetId);
  const { physicalDefense } = enemyStats(target);
  const guarded = defending.has(targetId);
  const dealt = combatDamage(characterSheet(state.character).attackDamage, guarded ? BALANCE.combat.defend : 1, physicalDefense);
  const health = Math.max(0, target.health - dealt);
  results.push(`${name} hits ${target.name}${guarded ? ' through its guard' : ''} for ${dealt} (${target.health} → ${health}).`);
  let next = updateEnemy(state, targetId, { health });
  if (health === 0) {
    next = setEnemyState(next, targetId, 'defeated');
    results.push(`${target.name} is defeated.`);
  }
  return next;
}

function enemyTurn(state: AdventureState, id: string, defending: Set<string>, results: string[]): AdventureState {
  const self = enemy(state, id);
  const stats = enemyStats(self);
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
  const dealt = combatDamage(stats.attackDamage, guarded ? BALANCE.combat.defend : 1, characterSheet(character).physicalDefense);
  const health = Math.max(0, character.health - dealt);
  results.push(`${self.name} hits ${character.name}${guarded ? ' through a raised guard' : ''} for ${dealt} (${character.health} → ${health}).`);
  return { ...state, character: { ...character, health } };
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
    inventory: drops.reduce((inventory, type) => addItem(inventory, { name: type, kind: 'consumable', type, quantity: 1 }), before.inventory),
  };
  const rewards = [...describeChanges(before, character), ...drops.map((d) => `Took ${d}`)];
  const here = currentLocation(state).name;
  const chronicle = [
    defeated.length && `Defeated ${list(defeated.map((e) => e.name))} at ${here}.`,
    fled.length && `${list(fled.map((e) => e.name))} fled from ${state.character.name} at ${here}.`,
  ].filter((entry): entry is string => !!entry);
  const won = chronicle.reduce(addToChronicle, { ...state, character });
  return { ...won, combat: { ...combat, outcome: 'victory', rewards } };
}

function endInDefeat(state: AdventureState): { state: AdventureState } {
  const victors = activeEnemies(state).map(({ id }) => enemy(state, id).name);
  const fallen = addToChronicle(state, `${state.character.name} fell in Combat against ${list(victors)} at ${currentLocation(state).name}.`);
  return { state: { ...fallen, combat: { ...state.combat!, outcome: 'defeat' }, ending: 'Defeat' } };
}

const badlyHurt = (e: Enemy) => e.health <= enemyStats(e).maxHealth * BALANCE.combat.retreatAt;

const activeEnemies = (state: AdventureState) => (state.combat?.enemies ?? []).filter((e) => e.state === 'active');

const isActive = (state: AdventureState, id: string) => activeEnemies(state).some((e) => e.id === id);

const enemy = (state: AdventureState, id: string): Enemy => state.world.enemies.find((e) => e.id === id)!;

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
