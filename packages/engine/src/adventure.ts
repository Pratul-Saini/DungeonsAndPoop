import type { Character } from './character.ts';
import type { Attribute, Relationship } from './rulebook.ts';
import type { Boss, MainQuest, SignificantNpc, SkeletonLocation } from './skeleton.ts';

export type ActionSource = 'suggested' | 'custom' | 'combat';

export interface PlayerAction {
  text: string;
  source: ActionSource;
}

export type Difficulty = 'Easy' | 'Moderate' | 'Hard';

export interface SuggestedAction {
  label: string;
  check?: { targetId: string; attribute: Attribute; difficulty: Difficulty };
}

export type Classification = 'guaranteed' | 'uncertain' | 'impossible';

// Proposals from the Narrator; the engine decides whether and how they apply.
export type NarratorToolCall = { tool: 'start_scene'; title: string };

export interface Location extends Omit<SkeletonLocation, 'connections'> {
  connections: string[];
  discovered: boolean;
}

export interface Npc extends SignificantNpc {
  relationship: Relationship;
}

export interface World {
  premise: string;
  locations: Location[];
  mainQuest: MainQuest;
  boss: Boss & { level: number };
  npcs: Npc[];
}

export interface AdventureState {
  title: string;
  locationId: string;
  character: Character;
  suggestedActions: SuggestedAction[];
  world: World;
}

export type Command =
  | {
      type: 'resolvePlayerAction';
      action: PlayerAction;
      narration: string;
      suggestedActions: SuggestedAction[];
      toolCalls?: NarratorToolCall[];
      classification?: Classification;
    }
  | {
      type: 'openAdventure';
      narration: string;
      suggestedActions: SuggestedAction[];
      toolCalls?: NarratorToolCall[];
    };

export type AdventureEvent =
  | { type: 'playerActed'; text: string; source: ActionSource }
  | { type: 'sceneStarted'; title: string }
  | { type: 'narrated'; text: string; refusal?: boolean };

export interface ApplyResult {
  state: AdventureState;
  events: AdventureEvent[];
}

export function apply(state: AdventureState, command: Command): ApplyResult {
  switch (command.type) {
    case 'resolvePlayerAction':
      if (command.classification === 'impossible') {
        return {
          state,
          events: [
            { type: 'playerActed', text: command.action.text, source: command.action.source },
            { type: 'narrated', text: command.narration, refusal: true },
          ],
        };
      }
      return {
        state: { ...state, suggestedActions: command.suggestedActions },
        events: [
          { type: 'playerActed', text: command.action.text, source: command.action.source },
          ...(command.toolCalls ?? []).map(applyToolCall),
          { type: 'narrated', text: command.narration },
        ],
      };
    case 'openAdventure': {
      // Arriving at the starting location opens a Scene even if the Narrator named none.
      const scenes = (command.toolCalls ?? []).map(applyToolCall);
      return {
        state: { ...state, suggestedActions: command.suggestedActions },
        events: [
          ...(scenes.length ? scenes : [{ type: 'sceneStarted' as const, title: currentLocation(state).name }]),
          { type: 'narrated', text: command.narration },
        ],
      };
    }
  }
}

export function currentLocation(state: AdventureState): Location {
  return state.world.locations.find((l) => l.id === state.locationId)!;
}

function applyToolCall(call: NarratorToolCall): AdventureEvent {
  switch (call.tool) {
    case 'start_scene':
      return { type: 'sceneStarted', title: call.title };
  }
}
