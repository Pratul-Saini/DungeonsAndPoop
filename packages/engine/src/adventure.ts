export type ActionSource = 'suggested' | 'custom' | 'combat';

export interface PlayerAction {
  text: string;
  source: ActionSource;
}

export interface SuggestedAction {
  label: string;
}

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
};

export type AdventureEvent =
  | { type: 'playerActed'; text: string; source: ActionSource }
  | { type: 'narrated'; text: string };

export interface ApplyResult {
  state: AdventureState;
  events: AdventureEvent[];
}

export function apply(state: AdventureState, command: Command): ApplyResult {
  switch (command.type) {
    case 'resolvePlayerAction':
      return {
        state: { ...state, suggestedActions: command.suggestedActions },
        events: [
          { type: 'playerActed', text: command.action.text, source: command.action.source },
          { type: 'narrated', text: command.narration },
        ],
      };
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
