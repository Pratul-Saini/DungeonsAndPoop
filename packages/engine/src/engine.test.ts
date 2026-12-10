import { describe, expect, it } from 'vitest';
import { apply, beginAdventure } from './index.ts';
import { skeleton, wren } from './testing.ts';

const begun = beginAdventure(wren, skeleton);
if (!begun.ok) throw new Error(begun.errors.join('\n'));
const adventure = () => begun.state;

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

describe('state changed by a Player Action', () => {
  const partialSuccess = {
    targetId: 'chapel-door',
    attribute: 'Strength',
    difficulty: 'Moderate',
    threshold: 10,
    attributeModifier: -1,
    situationalModifier: 0,
    reason: '',
    roll: 9,
    total: 8,
    degree: 'Partial Success',
  } as const;

  it('is entered after the narration, listing each change, and marks the drawers it changed', () => {
    const { state, events } = apply(adventure(), {
      type: 'resolvePlayerAction',
      action: { text: 'I shoulder the door', source: 'custom' },
      narration: 'The door gives, and so does your shoulder.',
      suggestedActions: [{ label: 'Step inside' }],
      classification: 'uncertain',
      toolCalls: [{ tool: 'propose_consequence', tier: 'moderate', kind: 'harm', reason: 'A wrenched shoulder' }],
      skillCheck: { leadIn: 'You brace against the oak.', check: partialSuccess },
    });

    // Wren starts at 20 health; a moderate harm costs 6.
    expect(events.slice(-2)).toEqual([
      { type: 'narrated', text: 'The door gives, and so does your shoulder.' },
      { type: 'stateChanged', changes: ['A moderate harm: A wrenched shoulder', 'Health 20 → 14'] },
    ]);
    expect(state.character.health).toBe(14);
    expect(state.changedDrawers).toEqual(['character', 'map']);
  });

  it('enters nothing when the action changed nothing', () => {
    const { events } = apply(adventure(), {
      type: 'resolvePlayerAction',
      action: { text: 'I listen', source: 'custom' },
      narration: 'Only the bell.',
      suggestedActions: [{ label: 'Wait' }],
      classification: 'guaranteed',
    });

    expect(events.map((e) => e.type)).not.toContain('stateChanged');
  });
});
