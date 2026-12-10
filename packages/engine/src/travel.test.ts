import { describe, expect, it } from 'vitest';
import { apply, beginAdventure, travelErrors, type AdventureState, type NarratorToolCall } from './index.ts';
import { skeleton, wren } from './testing.ts';

const begun = beginAdventure(wren, skeleton);
if (!begun.ok) throw new Error(begun.errors.join('\n'));
const adventure = () => begun.state;

const act = (state: AdventureState, toolCalls: NarratorToolCall[]) =>
  apply(state, {
    type: 'resolvePlayerAction',
    action: { text: 'I wade toward the chapel', source: 'custom' },
    narration: 'Reeds part around you.',
    suggestedActions: [{ label: 'Look around' }],
    toolCalls,
    classification: 'guaranteed',
  });

describe('travelling to a connected location', () => {
  it('moves the Character there, discovers it and opens a Scene named for it before the narration', () => {
    const { state, events } = act(adventure(), [{ tool: 'move_to', locationId: 'chapel' }]);

    expect(state.locationId).toBe('chapel');
    expect(state.world.locations.find((l) => l.id === 'chapel')?.discovered).toBe(true);
    expect(events).toEqual([
      { type: 'playerActed', text: 'I wade toward the chapel', source: 'custom' },
      { type: 'sceneStarted', title: 'chapel' },
      { type: 'narrated', text: 'Reeds part around you.' },
      { type: 'stateChanged', changes: ['Discovered chapel', 'XP 0 → 15'] },
    ]);
  });

  it('takes the Narrator’s Scene title instead, when it names one', () => {
    const { events } = act(adventure(), [
      { tool: 'move_to', locationId: 'chapel' },
      { tool: 'start_scene', title: 'Into the Black Water' },
    ]);

    expect(events.filter((e) => e.type === 'sceneStarted')).toEqual([
      { type: 'sceneStarted', title: 'Into the Black Water' },
    ]);
  });
});

describe('a proposed move', () => {
  it.each([
    [
      'a location not connected to the current one',
      [{ tool: 'move_to', locationId: 'crypt' }],
      /"crypt" is not connected/,
    ],
    [
      'more than one move',
      [
        { tool: 'move_to', locationId: 'chapel' },
        { tool: 'move_to', locationId: 'crypt' },
      ],
      /at most one move_to/,
    ],
    [
      'a move alongside a Skill Check',
      [
        { tool: 'move_to', locationId: 'chapel' },
        {
          tool: 'request_skill_check',
          targetId: 'reeds',
          attribute: 'Dexterity',
          difficulty: 'Easy',
          situationalModifier: 0,
          reason: '',
        },
      ],
      /Skill Check/,
    ],
  ] as [string, NarratorToolCall[], RegExp][])('is refused for %s', (_, toolCalls, error) => {
    expect(travelErrors(adventure(), toolCalls)).toEqual([expect.stringMatching(error)]);
  });

  it('is allowed along a connection, even to an undiscovered location', () => {
    expect(travelErrors(adventure(), [{ tool: 'move_to', locationId: 'chapel' }])).toEqual([]);
  });
});

describe('the Chronicle', () => {
  it('is written by the engine for arriving, travelling, Skill Check results and consequences, and nothing else', () => {
    const opened = apply(adventure(), { type: 'openAdventure', narration: 'Fog.', suggestedActions: [] }).state;
    const travelled = act(act(opened, [{ tool: 'move_to', locationId: 'chapel' }]).state, [
      { tool: 'move_to', locationId: 'saltmarsh' },
    ]).state;
    const idle = act(travelled, []).state;
    const { state } = apply(idle, {
      type: 'resolvePlayerAction',
      action: { text: 'I shoulder the door', source: 'custom' },
      narration: 'The door gives, and so does your shoulder.',
      suggestedActions: [],
      classification: 'uncertain',
      toolCalls: [{ tool: 'propose_consequence', tier: 'moderate', kind: 'harm', reason: 'A wrenched shoulder' }],
      skillCheck: {
        leadIn: 'You brace against the oak.',
        check: {
          targetId: 'chapel-door',
          attribute: 'Strength',
          difficulty: 'Moderate',
          threshold: 10,
          attributeModifier: -1,
          situationalModifier: 0,
          reason: 'The door is swollen shut',
          roll: 9,
          total: 8,
          degree: 'Partial Success',
        },
      },
    });

    expect(state.chronicle).toEqual([
      'The Adventure began at saltmarsh.',
      'Discovered chapel.',
      'Travelled to saltmarsh.',
      'A Partial Success on Strength against "chapel-door" (The door is swollen shut).',
      'A moderate harm: A wrenched shoulder.',
    ]);
  });
});
