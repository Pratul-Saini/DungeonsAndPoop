import type { Character } from './character.ts';
import type { Attribute, ConsequenceKind, ConsequenceTier, Difficulty, Relationship } from './rulebook.ts';
import type { Boss, MainQuest, SignificantNpc, SkeletonLocation } from './skeleton.ts';
import { settleRetryLocks, type RetryLock } from './retryLocks.ts';
import type { RolledSkillCheck } from './skillCheck.ts';

export type ActionSource = 'suggested' | 'custom' | 'combat';

export interface CheckHint {
  targetId: string;
  attribute: Attribute;
  difficulty: Difficulty;
}

export interface PlayerAction {
  text: string;
  source: ActionSource;
  // The check a chosen suggestion promised, which binds the Narrator.
  check?: CheckHint;
}

export interface SuggestedAction {
  label: string;
  check?: CheckHint;
  // Set by the engine when the check's approach has already failed here.
  locked?: boolean;
}

export type Classification = 'guaranteed' | 'uncertain' | 'impossible';

// Proposals from the Narrator; the engine decides whether and how they apply.
export type NarratorToolCall =
  | { tool: 'start_scene'; title: string }
  | {
      tool: 'request_skill_check';
      targetId: string;
      attribute: Attribute;
      difficulty: Difficulty;
      situationalModifier: number;
      reason: string;
    }
  | { tool: 'propose_consequence'; tier: ConsequenceTier; kind: ConsequenceKind; reason: string };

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
  retryLocks: RetryLock[];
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
      // The first Narrator response, which led up to the Skill Check rolled before this narration.
      skillCheck?: { leadIn: string; leadInToolCalls?: NarratorToolCall[]; check: RolledSkillCheck };
    }
  // The action is not used up, but a failed roll the Player has already seen still stands.
  | { type: 'abandonPlayerAction'; rolledCheck?: RolledSkillCheck }
  | {
      type: 'openAdventure';
      narration: string;
      suggestedActions: SuggestedAction[];
      toolCalls?: NarratorToolCall[];
    };

export type AdventureEvent =
  | { type: 'playerActed'; text: string; source: ActionSource }
  | { type: 'sceneStarted'; title: string }
  | { type: 'narrated'; text: string; refusal?: boolean }
  | { type: 'skillChecked'; check: RolledSkillCheck }
  | { type: 'consequenceIncurred'; tier: ConsequenceTier; kind: ConsequenceKind; reason: string };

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
      const leadIn: AdventureEvent[] = command.skillCheck
        ? [
            ...(command.skillCheck.leadInToolCalls ?? []).flatMap(applyToolCall),
            { type: 'narrated', text: command.skillCheck.leadIn },
            { type: 'skillChecked', check: command.skillCheck.check },
          ]
        : [];
      return {
        state: settleRetryLocks({ ...state, suggestedActions: command.suggestedActions }, command.skillCheck?.check),
        events: [
          { type: 'playerActed', text: command.action.text, source: command.action.source },
          ...leadIn,
          ...(command.toolCalls ?? []).flatMap(applyToolCall),
          { type: 'narrated', text: command.narration },
        ],
      };
    case 'abandonPlayerAction':
      return { state: settleRetryLocks(state, command.rolledCheck), events: [] };
    case 'openAdventure': {
      // Arriving at the starting location opens a Scene even if the Narrator named none.
      const scenes = (command.toolCalls ?? []).flatMap(applyToolCall);
      return {
        state: settleRetryLocks({ ...state, suggestedActions: command.suggestedActions }),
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

// The Skill Check itself is applied from the Command, already rolled.
function applyToolCall(call: NarratorToolCall): AdventureEvent[] {
  switch (call.tool) {
    case 'start_scene':
      return [{ type: 'sceneStarted', title: call.title }];
    case 'request_skill_check':
      return [];
    // Recorded only until the Character has health and an inventory to take it from.
    case 'propose_consequence':
      return [{ type: 'consequenceIncurred', tier: call.tier, kind: call.kind, reason: call.reason }];
  }
}
