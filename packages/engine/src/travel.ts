import { currentLocation, type AdventureState, type NarratorToolCall } from './adventure.ts';

export interface MapLocation {
  id: string;
  name: string;
  description: string;
  safe: boolean;
  connections: string[];
}

export interface DiscoveredMap {
  currentLocationId: string;
  locations: MapLocation[];
}

// What the Player may see: an undiscovered location, even its id, would spoil exploration.
export function discoveredMap({ locationId, world }: AdventureState): DiscoveredMap {
  const discovered = world.locations.filter((l) => l.discovered);
  const known = new Set(discovered.map((l) => l.id));
  return {
    currentLocationId: locationId,
    locations: discovered.map(({ id, name, description, safe, connections }) => ({
      id,
      name,
      description,
      safe,
      connections: connections.filter((c) => known.has(c)),
    })),
  };
}

// Messages are fed back to the Narrator on a retry, so they say what to fix.
export function travelErrors(state: AdventureState, toolCalls: NarratorToolCall[]): string[] {
  const moves = toolCalls.filter((c) => c.tool === 'move_to');
  const [move] = moves;
  if (!move) return [];
  const errors: string[] = [];
  if (moves.length > 1) errors.push('Propose at most one move_to per response.');
  const here = currentLocation(state);
  if (!here.connections.includes(move.locationId)) {
    errors.push(
      `"${move.locationId}" is not connected to ${here.name}; move only to one of its exits: ${here.connections.join(', ')}.`,
    );
  }
  // The roll belongs to where the attempt is made; the move can follow once the result is known.
  if (toolCalls.some((c) => c.tool === 'request_skill_check')) {
    errors.push('Do not move in the same response as a Skill Check; move once the result is known.');
  }
  return errors;
}
