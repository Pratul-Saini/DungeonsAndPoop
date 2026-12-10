import { addToChronicle, currentLocation, type AdventureState, type NarratorToolCall } from './adventure.ts';
import { unequipped, useOne } from './directCommands.ts';
import {
  allowedRarities,
  attributeModifier,
  BALANCE,
  ENEMY_TYPES,
  REWARD_TIERS,
  type ArmorTypeName,
  type ConsumableTypeName,
  type EnemyBehaviour,
  type EnemyTier,
  type EnemyTypeName,
  type Item,
  type Rarity,
  type WeaponTypeName,
} from './rulebook.ts';
import type { SignificantNpc } from './skeleton.ts';
import { npcCallErrors } from './npcs.ts';
import { startCombatErrors } from './combat.ts';
import { questCallErrors, withSideQuest, type SideQuestIdentity } from './quests.ts';
import { succeeded, type RolledSkillCheck } from './skillCheck.ts';

// Identity only (ADR-0002): the engine sets every number, quantity included.
export type ItemIdentity =
  | { name: string; kind: 'weapon'; type: WeaponTypeName; rarity: Rarity }
  | { name: string; kind: 'armor'; type: ArmorTypeName; rarity: Rarity }
  | { name: string; kind: 'consumable'; type: ConsumableTypeName };

export type EntityIdentity =
  | ({ kind: 'npc' } & Omit<SignificantNpc, 'locationId' | 'allies'>)
  | { kind: 'enemy'; id: string; name: string; description: string; type: EnemyTypeName; tier: EnemyTier }
  // Created as it is first opened, so its contents are fixed from then on.
  | { kind: 'container'; id: string; name: string; contents: ItemIdentity[] }
  | SideQuestIdentity;

export interface Container {
  id: string;
  name: string;
  locationId: string;
  items: Item[];
}

// Only what play changes is stored; enemyStats derives the rest.
export interface Enemy {
  id: string;
  name: string;
  description: string;
  type: EnemyTypeName;
  level: number;
  health: number;
  locationId: string;
}

export interface EnemyStats {
  behaviour: EnemyBehaviour;
  maxHealth: number;
  attackDamage: number;
  physicalDefense: number;
  magicalDefense: number;
  dexterity: number;
  initiative: number;
}

export function enemyStats({ type, level }: Pick<Enemy, 'type' | 'level'>): EnemyStats {
  const base = ENEMY_TYPES[type];
  const above = level - 1;
  const { health, damage } = BALANCE.enemyPerLevel;
  return {
    behaviour: base.behaviour,
    maxHealth: base.health + health * above,
    attackDamage: base.damage + damage * above,
    physicalDefense: base.physicalDefense + Math.floor(above / 2),
    magicalDefense: base.magicalDefense + Math.floor(above / 2),
    dexterity: base.dexterity,
    initiative: attributeModifier(base.dexterity),
  };
}

type ContentToolCall = Extract<NarratorToolCall, { tool: 'create_entity' | 'transfer_item' | 'propose_reward' }>;
type TransferCall = Extract<NarratorToolCall, { tool: 'transfer_item' }>;
type RewardCall = Extract<NarratorToolCall, { tool: 'propose_reward' }>;

export const CHARACTER = 'character';

// Checks one action's calls in order, so an item can be taken from a container opened earlier in the same action.
// The check is the action's rolled Skill Check, if any. Messages are fed back to the Narrator on a retry.
export function contentErrors(
  state: AdventureState,
  toolCalls: NarratorToolCall[],
  check?: RolledSkillCheck,
): string[] {
  const errors: string[] = [];
  const rewards = toolCalls.filter((c): c is RewardCall => c.tool === 'propose_reward');
  if (rewards.length > 1) errors.push('Propose at most one reward per Player Action.');
  for (const reward of rewards) errors.push(...rewardErrors(reward, check));
  if (toolCalls.filter((c) => c.tool === 'create_entity' && c.entity.kind === 'container').length > 1) {
    errors.push('Open at most one new container per Player Action.');
  }
  errors.push(...npcCallErrors(state, toolCalls, check));
  errors.push(...startCombatErrors(state, toolCalls));
  errors.push(...questCallErrors(state, toolCalls, check));
  let current = state;
  for (const call of toolCalls) {
    if (call.tool === 'move_to') current = { ...current, locationId: call.locationId };
    if (call.tool !== 'create_entity' && call.tool !== 'transfer_item') continue;
    const callErrors =
      call.tool === 'create_entity' ? entityErrors(current, call.entity) : transferErrors(current, call);
    errors.push(...callErrors);
    if (!callErrors.length) current = applyContent(current, call).state;
  }
  return errors;
}

// Assumes the calls passed contentErrors.
export function applyContent(
  state: AdventureState,
  call: ContentToolCall,
): { state: AdventureState; changes: string[] } {
  switch (call.tool) {
    case 'create_entity':
      return { state: createEntity(state, call.entity), changes: [] };
    case 'transfer_item':
      return transferItem(state, call);
    case 'propose_reward': {
      const { xp, crowns } = BALANCE.reward[call.tier];
      const character = { ...state.character, xp: state.character.xp + xp, crowns: state.character.crowns + crowns };
      return { state: addToChronicle({ ...state, character }, `A ${call.tier} reward: ${call.reason}.`), changes: [] };
    }
  }
}

function createEntity(state: AdventureState, entity: EntityIdentity): AdventureState {
  const { world, locationId, character } = state;
  switch (entity.kind) {
    case 'npc': {
      const { kind: _, ...npc } = entity;
      return {
        ...state,
        world: {
          ...world,
          npcs: [...world.npcs, { ...npc, locationId, relationship: 'Neutral', memories: [], alive: true, met: false }],
        },
      };
    }
    case 'enemy': {
      const { id, name, description, type, tier } = entity;
      const level = clamp(character.level + BALANCE.enemyTierOffset[tier], 1, BALANCE.bossLevel - 1);
      const enemy: Enemy = {
        id,
        name,
        description,
        type,
        level,
        health: enemyStats({ type, level }).maxHealth,
        locationId,
      };
      return { ...state, world: { ...world, enemies: [...world.enemies, enemy] } };
    }
    case 'container': {
      const container: Container = { id: entity.id, name: entity.name, locationId, items: entity.contents.map(toItem) };
      const opened = { ...state, world: { ...world, containers: [...world.containers, container] } };
      return addToChronicle(opened, `Opened ${entity.name} at ${currentLocation(state).name}.`);
    }
    case 'quest': {
      return addToChronicle(withSideQuest(state, entity), `Took on the quest ${entity.name}.`);
    }
  }
}

function transferItem(
  state: AdventureState,
  { item: name, from, to }: TransferCall,
): { state: AdventureState; changes: string[] } {
  const leaving = from === CHARACTER;
  const container = state.world.containers.find((c) => c.id === (leaving ? to : from))!;
  const item = (leaving ? state.character.inventory : container.items).find((i) => i.name === name)!;
  const one = { ...unequipped(item), quantity: 1 };
  const inventory = leaving ? useOne(state.character.inventory, item) : addItem(state.character.inventory, one);
  const items = leaving ? addItem(container.items, one) : useOne(container.items, item);
  const containers = state.world.containers.map((c) => (c === container ? { ...c, items } : c));
  const note = leaving ? `Left ${name} in ${container.name}` : `Took ${name} from ${container.name}`;
  const next = { ...state, character: { ...state.character, inventory }, world: { ...state.world, containers } };
  return { state: addToChronicle(next, `${note}.`), changes: [note] };
}

function rewardErrors({ tier }: RewardCall, check?: RolledSkillCheck): string[] {
  if (!succeeded(check)) {
    return ['A reward is earned only by a Skill Check that succeeded in this same action; propose none.'];
  }
  const cap = BALANCE.rewardCap[check.difficulty];
  return REWARD_TIERS.indexOf(tier) > REWARD_TIERS.indexOf(cap)
    ? [`A ${check.difficulty} challenge earns at most a ${cap} reward.`]
    : [];
}

function entityErrors(state: AdventureState, entity: EntityIdentity): string[] {
  const existing = state.world.containers.find((c) => c.id === entity.id);
  if (existing) {
    const left = existing.items.map((i) => i.name).join(', ') || 'nothing';
    return [`${existing.name} ("${existing.id}") was already opened and now holds ${left}; it cannot be filled again.`];
  }
  if (takenIds(state).has(entity.id))
    return [`The id "${entity.id}" is already in use; give the new ${entity.kind} its own id.`];
  if (entity.kind !== 'container') return [];

  const errors: string[] = [];
  if (entity.contents.length > BALANCE.containerMaxItems) {
    errors.push(`A container holds at most ${BALANCE.containerMaxItems} items.`);
  }
  if (new Set(entity.contents.map((i) => i.name)).size !== entity.contents.length) {
    errors.push('Give each item in a container its own name.');
  }
  const { level } = state.character;
  const allowed = allowedRarities(level, 'loot');
  for (const item of entity.contents) {
    if (item.kind === 'consumable' || allowed.includes(item.rarity)) continue;
    errors.push(
      item.rarity === 'Legendary'
        ? `${item.name} cannot be Legendary: Legendary items come only as the boss's drop or a main-quest reward.`
        : `${item.name} is too rare for a level ${level} Character; make it ${allowed.at(-1)} or less.`,
    );
  }
  return errors;
}

function transferErrors(state: AdventureState, { item, from, to }: TransferCall): string[] {
  if ((from === CHARACTER) === (to === CHARACTER)) {
    return [`transfer_item moves an item between "${CHARACTER}" and a container; one end must be "${CHARACTER}".`];
  }
  const leaving = from === CHARACTER;
  const containerId = leaving ? to : from;
  const container = state.world.containers.find((c) => c.id === containerId && c.locationId === state.locationId);
  if (!container)
    return [`There is no container "${containerId}" here; open it with create_entity before taking from it.`];
  const [source, destination] = leaving
    ? [state.character.inventory, container.items]
    : [container.items, state.character.inventory];
  const moved = source.find((i) => i.name === item);
  if (!moved) return [`${leaving ? state.character.name : container.name} holds no ${item}.`];
  // Items are found by name, so two different ones may not share it.
  const clash = destination.find((i) => i.name === item);
  if (clash && !stacks(clash, moved))
    return [`${leaving ? container.name : state.character.name} already holds a ${item}.`];
  return [];
}

function takenIds({ world }: AdventureState): Set<string> {
  return new Set([
    CHARACTER,
    ...[world.locations, world.npcs, world.enemies, world.containers, world.quests].flatMap((all) =>
      all.map((e) => e.id),
    ),
  ]);
}

function toItem(identity: ItemIdentity): Item {
  return { ...identity, quantity: 1 };
}

// Like consumables stack, as the starting potions do; equipment never does.
export function addItem(items: Item[], item: Item): Item[] {
  const same = items.find((i) => stacks(i, item));
  return same ? items.map((i) => (i === same ? { ...i, quantity: i.quantity + item.quantity } : i)) : [...items, item];
}

function stacks(a: Item, b: Item): boolean {
  return a.kind === 'consumable' && b.kind === 'consumable' && a.name === b.name && a.type === b.type;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
