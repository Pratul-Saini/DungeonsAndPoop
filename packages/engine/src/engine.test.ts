import { describe, expect, it } from 'vitest';
import { apply, CLASSES, createCharacter, starterAdventure } from './index.ts';

const created = createCharacter({
  name: 'Wren Ashdown',
  description: '',
  background: '',
  class: 'Rogue',
  attributes: CLASSES.Rogue.recommendedSpread,
});
if (!created.ok) throw new Error(created.errors.join('\n'));
const adventure = () => starterAdventure(created.character);

describe('resolving a custom Player Action', () => {
  it('records the action, then any new Scene, then the narration, and adopts the new suggested actions', () => {
    const before = adventure();

    const { state, events } = apply(before, {
      type: 'resolvePlayerAction',
      action: { text: 'I knock on the chapel door', source: 'custom' },
      narration: 'The door groans open onto darkness.',
      suggestedActions: [{ label: 'Step inside' }, { label: 'Call out' }],
      toolCalls: [{ tool: 'start_scene', title: 'The Drowned Chapel' }],
      classification: 'guaranteed',
    });

    expect(events).toEqual([
      { type: 'playerActed', text: 'I knock on the chapel door', source: 'custom' },
      { type: 'sceneStarted', title: 'The Drowned Chapel' },
      { type: 'narrated', text: 'The door groans open onto darkness.' },
    ]);
    expect(state.suggestedActions).toEqual([{ label: 'Step inside' }, { label: 'Call out' }]);
  });
});

describe('resolving an impossible custom Player Action', () => {
  it('records an in-world refusal and changes nothing, ignoring any proposed changes', () => {
    const before = adventure();

    const { state, events } = apply(before, {
      type: 'resolvePlayerAction',
      action: { text: 'I fly to the top of the bell tower', source: 'custom' },
      narration: 'You leap, and the marsh keeps you exactly where you are.',
      suggestedActions: [{ label: 'Climb the tower stairs' }, { label: 'Wade toward the chapel' }],
      toolCalls: [{ tool: 'start_scene', title: 'The Bell Tower' }],
      classification: 'impossible',
    });

    expect(events).toEqual([
      { type: 'playerActed', text: 'I fly to the top of the bell tower', source: 'custom' },
      { type: 'narrated', text: 'You leap, and the marsh keeps you exactly where you are.', refusal: true },
    ]);
    expect(state).toEqual(before);
  });
});
