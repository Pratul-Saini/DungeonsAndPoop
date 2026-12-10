import type { AdventureState, CheckHint } from './adventure.ts';
import type { Attribute, DegreeOfSuccess, Relationship } from './rulebook.ts';
import type { RolledSkillCheck } from './skillCheck.ts';

// What the Character had going for them when the approach failed; a meaningful change lifts the lock.
interface Circumstances {
  locationId: string;
  level: number;
  items: Record<string, number>;
  relationships: Record<string, Relationship>;
}

export interface RetryLock {
  targetId: string;
  attribute: Attribute;
  circumstances: Circumstances;
}

const FAILED: DegreeOfSuccess[] = ['Failure', 'Severe Failure'];

export function isLocked(
  state: AdventureState,
  { targetId, attribute }: Pick<CheckHint, 'targetId' | 'attribute'>,
): boolean {
  return state.retryLocks.some((l) => l.targetId === targetId && l.attribute === attribute);
}

// Run after every change to the state, so the locks and the suggestions marked with them stay current.
// Locks are dropped as soon as circumstances differ, so leaving and returning cannot bring one back.
export function settleRetryLocks(state: AdventureState, rolled?: RolledSkillCheck): AdventureState {
  const now = circumstances(state);
  const held = state.retryLocks
    .filter((l) => !changed(l.circumstances, now))
    .map((l) => ({ ...l, circumstances: { ...l.circumstances, items: fewest(l.circumstances.items, now.items) } }));
  const settled = { ...state, retryLocks: held };
  if (rolled && FAILED.includes(rolled.degree) && !isLocked(settled, rolled)) {
    settled.retryLocks = [...held, { targetId: rolled.targetId, attribute: rolled.attribute, circumstances: now }];
  }
  return {
    ...settled,
    suggestedActions: settled.suggestedActions.map(({ locked: _, ...s }) =>
      s.check && isLocked(settled, s.check) ? { ...s, locked: true } : s,
    ),
  };
}

function circumstances({ locationId, character, world }: AdventureState): Circumstances {
  const items: Record<string, number> = {};
  for (const item of character.inventory) items[item.name] = (items[item.name] ?? 0) + item.quantity;
  return {
    locationId,
    level: character.level,
    items,
    relationships: Object.fromEntries(world.npcs.map((npc) => [npc.id, npc.relationship])),
  };
}

// Using up an item is no reason to try again, so only gains count; an NPC met since is not a Relationship change.
function changed(then: Circumstances, now: Circumstances): boolean {
  return (
    then.locationId !== now.locationId ||
    then.level !== now.level ||
    Object.entries(now.items).some(([name, quantity]) => quantity > (then.items[name] ?? 0)) ||
    Object.entries(then.relationships).some(
      ([id, relationship]) => id in now.relationships && now.relationships[id] !== relationship,
    )
  );
}

// Remembers the least the Character has held since the lock, so gaining back a used-up item counts as a gain.
function fewest(then: Record<string, number>, now: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(then).map(([name, quantity]) => [name, Math.min(quantity, now[name] ?? 0)]));
}
