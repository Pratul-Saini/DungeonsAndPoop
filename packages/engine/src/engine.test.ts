import { describe, expect, it } from 'vitest';
import { apply, starterAdventure } from './index.ts';

describe('resolving a custom Player Action', () => {
  it('records the action before the narration and adopts the new suggested actions', () => {
    const before = starterAdventure();

    const { state, events } = apply(before, {
      type: 'resolvePlayerAction',
      action: { text: 'I knock on the chapel door', source: 'custom' },
      narration: 'The door groans open onto darkness.',
      suggestedActions: [{ label: 'Step inside' }, { label: 'Call out' }],
    });

    expect(events).toEqual([
      { type: 'playerActed', text: 'I knock on the chapel door', source: 'custom' },
      { type: 'narrated', text: 'The door groans open onto darkness.' },
    ]);
    expect(state.suggestedActions).toEqual([{ label: 'Step inside' }, { label: 'Call out' }]);
  });
});
