import type { AdventureState, World } from './adventure.ts';
import type { Character } from './character.ts';
import { BALANCE } from './rulebook.ts';
import { mainQuest } from './quests.ts';
import { stockMerchant } from './trade.ts';

// Identity only (ADR-0002): the Narrator writes no numbers here; the engine derives them in beginAdventure.
export interface SkeletonLocation {
  id: string;
  name: string;
  description: string;
  safe: boolean;
  // An inn charges for lodging; it must also be safe.
  inn?: boolean;
  connections: string[];
}

export interface QuestPath {
  id: string;
  name: string;
  description: string;
}

export interface MainQuest {
  name: string;
  description: string;
  paths: QuestPath[];
}

export interface Boss {
  name: string;
  description: string;
  locationId: string;
}

export interface SignificantNpc {
  id: string;
  name: string;
  description: string;
  role: string;
  personality: string;
  motivations: string;
  knowledge: string;
  locationId: string;
  // A merchant trades with the Character from stock the engine sets.
  merchant?: boolean;
  // Ids of the Significant NPCs who would avenge them; alliances hold both ways.
  allies?: string[];
}

export interface SkeletonWorld {
  title: string;
  premise: string;
  startingLocationId: string;
  locations: SkeletonLocation[];
}

export interface SkeletonQuest {
  mainQuest: MainQuest;
  boss: Boss;
}

export interface AdventureSkeleton extends SkeletonWorld, SkeletonQuest {
  significantNpcs: SignificantNpc[];
}

// Messages are fed back to the Narrator on a retry, so they say what to fix.
export function worldErrors({ startingLocationId, locations }: SkeletonWorld): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const { id } of locations) {
    if (ids.has(id)) errors.push(`Location id "${id}" is used more than once.`);
    ids.add(id);
  }
  for (const location of locations) {
    for (const target of location.connections) {
      if (!ids.has(target)) errors.push(`Location "${location.id}" connects to "${target}", which is not a location.`);
    }
  }
  if (!ids.has(startingLocationId)) {
    errors.push(`The starting location "${startingLocationId}" is not one of the locations.`);
  } else {
    const reachable = reachableFrom(startingLocationId, symmetricConnections(locations));
    for (const id of ids) {
      if (!reachable.has(id)) errors.push(`Location "${id}" cannot be reached from the starting location.`);
    }
  }
  if (!locations.some((l) => l.safe)) errors.push('At least one location must be a Safe Location.');
  for (const l of locations) {
    if (l.inn && !l.safe) errors.push(`${l.name} is an inn, so it must also be safe.`);
  }
  return errors;
}

export function questErrors({ mainQuest, boss }: SkeletonQuest, locations: SkeletonLocation[]): string[] {
  const errors: string[] = [];
  if (mainQuest.paths.length < 2) errors.push('The main quest needs at least 2 paths to resolve it.');
  if (new Set(mainQuest.paths.map((p) => p.id)).size !== mainQuest.paths.length) {
    errors.push('Each main quest path needs its own id.');
  }
  if (!hasLocation(locations, boss.locationId)) {
    errors.push(`The boss is placed at "${boss.locationId}", which is not a location.`);
  }
  return errors;
}

export function npcErrors(npcs: SignificantNpc[], locations: SkeletonLocation[]): string[] {
  const errors: string[] = [];
  if (!npcs.length) errors.push('The Adventure needs at least one Significant NPC.');
  if (new Set(npcs.map((n) => n.id)).size !== npcs.length) errors.push('Each Significant NPC needs its own id.');
  for (const npc of npcs) {
    if (!hasLocation(locations, npc.locationId)) {
      errors.push(`${npc.name} is placed at "${npc.locationId}", which is not a location.`);
    }
    for (const ally of npc.allies ?? []) {
      if (ally === npc.id || !npcs.some((n) => n.id === ally)) {
        errors.push(`${npc.name} lists "${ally}" as an ally, who is not another Significant NPC.`);
      }
    }
  }
  return errors;
}

export function skeletonErrors(skeleton: AdventureSkeleton): string[] {
  return [
    ...worldErrors(skeleton),
    ...questErrors(skeleton, skeleton.locations),
    ...npcErrors(skeleton.significantNpcs, skeleton.locations),
  ];
}

export type BeginAdventureResult = { ok: true; state: AdventureState } | { ok: false; errors: string[] };

export function beginAdventure(character: Character, skeleton: AdventureSkeleton): BeginAdventureResult {
  const errors = skeletonErrors(skeleton);
  if (errors.length) return { ok: false, errors };
  const connections = symmetricConnections(skeleton.locations);
  const world: World = {
    premise: skeleton.premise,
    locations: skeleton.locations.map(({ connections: _, ...location }) => ({
      ...location,
      connections: [...connections.get(location.id)!],
      discovered: location.id === skeleton.startingLocationId,
    })),
    quests: [mainQuest(skeleton.mainQuest)],
    boss: { ...skeleton.boss, level: BALANCE.bossLevel },
    npcs: skeleton.significantNpcs.map((npc) => {
      const met = npc.locationId === skeleton.startingLocationId;
      const placed = { ...npc, relationship: 'Neutral' as const, memories: [], alive: true, met };
      return met ? stockMerchant(placed, character.level) : placed;
    }),
    enemies: [],
    containers: [],
  };
  return {
    ok: true,
    state: {
      title: skeleton.title,
      locationId: skeleton.startingLocationId,
      character,
      suggestedActions: [],
      retryLocks: [],
      world,
      chronicle: [],
      changedDrawers: [],
    },
  };
}

const hasLocation = (locations: SkeletonLocation[], id: string) => locations.some((l) => l.id === id);

// Travel works both ways even when the Narrator lists a connection on only one end.
function symmetricConnections(locations: SkeletonLocation[]): Map<string, Set<string>> {
  const graph = new Map(locations.map((l) => [l.id, new Set<string>()]));
  for (const { id, connections } of locations) {
    for (const target of connections) {
      if (!graph.has(target) || target === id) continue;
      graph.get(id)!.add(target);
      graph.get(target)!.add(id);
    }
  }
  return graph;
}

function reachableFrom(start: string, graph: Map<string, Set<string>>): Set<string> {
  const seen = new Set([start]);
  const queue = [start];
  for (const id of queue) {
    for (const next of graph.get(id) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}
