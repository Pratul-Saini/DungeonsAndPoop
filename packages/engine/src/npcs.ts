import { addToChronicle, currentLocation, type AdventureState, type NarratorToolCall, type Npc } from './adventure.ts';
import { RELATIONSHIPS, type Relationship } from './rulebook.ts';
import { succeeded, type RolledSkillCheck } from './skillCheck.ts';
import { stockMerchant } from './trade.ts';

type NpcToolCall = Extract<NarratorToolCall, { tool: 'shift_relationship' | 'record_npc_memory' | 'kill_npc' }>;

export interface Person {
  id: string;
  name: string;
  description: string;
  role: string;
  relationship: Relationship;
  memories: string[];
  alive: boolean;
}

export function peopleMet({ world }: AdventureState): Person[] {
  return world.npcs
    .filter((n) => n.met)
    .map(({ id, name, description, role, relationship, memories, alive }) => ({
      id,
      name,
      description,
      role,
      relationship,
      memories,
      alive,
    }));
}

export function meetPresentNpcs(state: AdventureState): AdventureState {
  const met = (n: Npc) => n.met || (n.alive && n.locationId === state.locationId);
  if (state.world.npcs.every((n) => n.met === met(n))) return state;
  const npcs = state.world.npcs.map((n) =>
    n.met === met(n) ? n : stockMerchant({ ...n, met: true }, state.character.level),
  );
  return { ...state, world: { ...state.world, npcs } };
}

// Checks one action's calls in order, so someone created or killed earlier in it counts.
// The check is the action's rolled Skill Check, if any. Messages are fed back to the Narrator on a retry.
export function npcCallErrors(
  state: AdventureState,
  toolCalls: NarratorToolCall[],
  check?: RolledSkillCheck,
): string[] {
  const errors: string[] = [];
  let { locationId } = state;
  const whereabouts = new Map(state.world.npcs.map((n) => [n.id, n.alive ? n.locationId : undefined]));
  const shifted = new Set<string>();
  for (const call of toolCalls) {
    if (call.tool === 'move_to') locationId = call.locationId;
    if (call.tool === 'create_entity' && call.entity.kind === 'npc') whereabouts.set(call.entity.id, locationId);
    if (call.tool !== 'shift_relationship' && call.tool !== 'record_npc_memory' && call.tool !== 'kill_npc') continue;
    const { npcId } = call;
    if (!whereabouts.has(npcId)) {
      errors.push(`There is no Significant NPC "${npcId}"; create them with create_entity first.`);
      continue;
    }
    const where = whereabouts.get(npcId);
    if (!where) {
      errors.push(`${npcId} is dead and can neither remember nor change their mind.`);
      continue;
    }
    if (call.tool === 'shift_relationship') {
      if (shifted.has(npcId)) errors.push(`Shift "${npcId}" at most one step per Player Action.`);
      shifted.add(npcId);
      // Flattery alone cannot win anyone over.
      if (call.step === 1 && !succeeded(check)) {
        errors.push(
          `Raise "${npcId}"'s Relationship only when this action earned it with a Skill Check that succeeded.`,
        );
      }
    }
    if (call.tool === 'kill_npc') {
      if (where !== locationId || !succeeded(check) || check.targetId !== npcId) {
        errors.push(
          `Kill "${npcId}" only when they are here and a Skill Check against "${npcId}" succeeded in this action.`,
        );
      }
      whereabouts.set(npcId, undefined);
    }
  }
  return errors;
}

// Assumes the calls passed npcCallErrors.
export function applyNpcCall(state: AdventureState, call: NpcToolCall): { state: AdventureState; changes: string[] } {
  const target = state.world.npcs.find((n) => n.id === call.npcId)!;
  switch (call.tool) {
    case 'record_npc_memory':
      return { state: remember(state, target, call.text), changes: [] };
    case 'shift_relationship':
      return setRelationship(remember(state, target, call.reason), target.id, shift(target.relationship, call.step));
    case 'kill_npc':
      return kill(state, target, call.reason);
  }
}

function kill(state: AdventureState, victim: Npc, reason: string): { state: AdventureState; changes: string[] } {
  const here = currentLocation(state);
  let next = addToChronicle(
    updateNpc(state, victim.id, { alive: false }),
    `Killed ${victim.name} at ${here.name}: ${reason}.`,
  );
  const changes = [`Killed ${victim.name}`];
  const allies = new Set([
    ...(victim.allies ?? []),
    ...state.world.npcs.filter((n) => n.allies?.includes(victim.id)).map((n) => n.id),
  ]);
  for (const npc of state.world.npcs) {
    if (npc === victim || !npc.alive) continue;
    const ally = allies.has(npc.id);
    const witness = npc.locationId === here.id;
    if (!ally && !witness) continue;
    const memory = witness
      ? `Saw the Character kill ${victim.name}.`
      : `Learned that the Character killed ${victim.name}.`;
    const reaction = ally ? 'Hostile' : lower(npc.relationship, 'Unfriendly');
    const reacted = setRelationship(remember(next, npc, memory), npc.id, reaction);
    next = reacted.state;
    changes.push(...reacted.changes);
  }
  return { state: next, changes };
}

function setRelationship(
  state: AdventureState,
  id: string,
  relationship: Relationship,
): { state: AdventureState; changes: string[] } {
  const npc = state.world.npcs.find((n) => n.id === id)!;
  if (npc.relationship === relationship) return { state, changes: [] };
  const note = `${npc.name}: ${npc.relationship} → ${relationship}`;
  return {
    state: addToChronicle(updateNpc(state, id, { relationship }), `${npc.name} became ${relationship}.`),
    changes: [note],
  };
}

function remember(state: AdventureState, npc: Npc, memory: string): AdventureState {
  const current = state.world.npcs.find((n) => n.id === npc.id)!;
  return updateNpc(state, npc.id, { memories: [...current.memories, memory] });
}

// At either end of the scale a shift is only remembered.
function shift(relationship: Relationship, step: 1 | -1): Relationship {
  const index = RELATIONSHIPS.indexOf(relationship) + step;
  return RELATIONSHIPS[Math.min(RELATIONSHIPS.length - 1, Math.max(0, index))]!;
}

const lower = (a: Relationship, b: Relationship) => (RELATIONSHIPS.indexOf(a) < RELATIONSHIPS.indexOf(b) ? a : b);

function updateNpc(state: AdventureState, id: string, change: Partial<Npc>): AdventureState {
  const npcs = state.world.npcs.map((n) => (n.id === id ? { ...n, ...change } : n));
  return { ...state, world: { ...state.world, npcs } };
}
