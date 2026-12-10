export type ActionSource = 'suggested' | 'custom' | 'combat';

export interface PlayerAction {
  text: string;
  source: ActionSource;
}

export type Attribute = 'Strength' | 'Dexterity' | 'Constitution' | 'Intelligence' | 'Wisdom' | 'Charisma';
export type Difficulty = 'Easy' | 'Moderate' | 'Hard';

export interface SuggestedAction {
  label: string;
  check?: { targetId: string; attribute: Attribute; difficulty: Difficulty };
}

export type Classification = 'guaranteed' | 'uncertain' | 'impossible';

// Proposals from the Narrator; the engine decides whether and how they apply.
export type NarratorToolCall = { tool: 'start_scene'; title: string };

export interface Character {
  name: string;
}

export interface AdventureState {
  title: string;
  location: string;
  character: Character;
  suggestedActions: SuggestedAction[];
}

export type Command = {
  type: 'resolvePlayerAction';
  action: PlayerAction;
  narration: string;
  suggestedActions: SuggestedAction[];
  toolCalls?: NarratorToolCall[];
  classification?: Classification;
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
  }
}

function applyToolCall(call: NarratorToolCall): AdventureEvent {
  switch (call.tool) {
    case 'start_scene':
      return { type: 'sceneStarted', title: call.title };
  }
}

// Placeholder until Adventure Skeleton generation exists.
export function starterAdventure(): AdventureState {
  return {
    title: 'The Drowned Bell',
    location: 'Saltmarsh',
    character: { name: 'Wren Ashdown' },
    suggestedActions: [{ label: 'Follow the toll of the bell' }, { label: 'Ask the ferryman about the chapel' }],
  };
}
