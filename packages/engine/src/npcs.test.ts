import { describe, expect, it } from 'vitest';
import {
  apply,
  beginAdventure,
  peopleMet,
  npcCallErrors,
  type AdventureState,
  type DegreeOfSuccess,
  type NarratorToolCall,
  type Npc,
  type RolledSkillCheck,
} from './index.ts';
import { skeleton, wren } from './testing.ts';

const begun = beginAdventure(wren, skeleton);
if (!begun.ok) throw new Error(begun.errors.join('\n'));
const adventure = () => begun.state;

const act = (state: AdventureState, toolCalls: NarratorToolCall[]) =>
  apply(state, {
    type: 'resolvePlayerAction',
    action: { text: 'I talk to Mira', source: 'custom' },
    narration: 'Mira frowns.',
    suggestedActions: [{ label: 'Look around' }],
    toolCalls,
    classification: 'guaranteed',
  });

const npc = (state: AdventureState, id: string): Npc => state.world.npcs.find((n) => n.id === id)!;

describe('a Relationship shift', () => {
  it('moves one step and is remembered for its reason', () => {
    const { state, events } = act(adventure(), [
      { tool: 'shift_relationship', npcId: 'mira', step: -1, reason: 'Tracked mud across her floor' },
    ]);

    expect(npc(state, 'mira')).toMatchObject({
      relationship: 'Unfriendly',
      memories: ['Tracked mud across her floor'],
    });
    expect(events.at(-1)).toEqual({ type: 'stateChanged', changes: ['Mira Vell: Neutral → Unfriendly'] });
  });
});

const shift = (step: 1 | -1): NarratorToolCall => ({
  tool: 'shift_relationship',
  npcId: 'mira',
  step,
  reason: 'Fixed her leaking roof',
});
const checked = (degree: DegreeOfSuccess): RolledSkillCheck => ({
  targetId: 'roof',
  attribute: 'Dexterity',
  difficulty: 'Moderate',
  threshold: 12,
  attributeModifier: 3,
  situationalModifier: 0,
  reason: '',
  roll: 10,
  total: 13,
  degree,
});

describe('raising a Relationship', () => {
  it.each([
    ['no Skill Check', undefined, false],
    ['a failed Skill Check', checked('Failure'), false],
    ['a Partial Success', checked('Partial Success'), true],
    ['a Success', checked('Success'), true],
  ])('backed by %s is allowed: %s', (_, check, allowed) => {
    expect(npcCallErrors(adventure(), [shift(1)], check)).toHaveLength(allowed ? 0 : 1);
  });

  it('needs no backing to go down, but moves at most one step per action', () => {
    expect(npcCallErrors(adventure(), [shift(-1)])).toEqual([]);
    expect(npcCallErrors(adventure(), [shift(-1), shift(-1)])).toEqual([
      expect.stringMatching(/one step per Player Action/),
    ]);
  });
});

describe('killing a Significant NPC', () => {
  const person = (id: string, locationId: string, allies: string[] = []) => ({
    ...skeleton.significantNpcs[0]!,
    id,
    name: id,
    locationId,
    allies,
  });
  const world = beginAdventure(wren, {
    ...skeleton,
    significantNpcs: [
      person('mira', 'saltmarsh', ['brother']),
      person('regular', 'saltmarsh'),
      person('brother', 'crypt'),
      person('stranger', 'chapel'),
    ],
  });
  if (!world.ok) throw new Error(world.errors.join('\n'));
  const regularIsFriendly = {
    ...world.state,
    world: {
      ...world.state.world,
      npcs: world.state.world.npcs.map((n) => (n.id === 'regular' ? { ...n, relationship: 'Friendly' as const } : n)),
    },
  };
  const stabbed = { ...checked('Success'), targetId: 'mira', attribute: 'Dexterity' as const };
  const kill: NarratorToolCall = { tool: 'kill_npc', npcId: 'mira', reason: 'Stabbed in the back' };

  it('turns every witness at least Unfriendly and the victim’s allies Hostile, and the victim stays dead', () => {
    const { state } = apply(regularIsFriendly, {
      type: 'resolvePlayerAction',
      action: { text: 'I stab Mira', source: 'custom' },
      narration: 'Mira falls.',
      suggestedActions: [{ label: 'Run' }],
      toolCalls: [kill],
      classification: 'uncertain',
      skillCheck: { leadIn: 'You draw your knife.', check: stabbed },
    });

    expect(Object.fromEntries(state.world.npcs.map((n) => [n.id, [n.alive, n.relationship]]))).toEqual({
      mira: [false, 'Neutral'],
      regular: [true, 'Unfriendly'],
      brother: [true, 'Hostile'],
      stranger: [true, 'Neutral'],
    });
    expect(npcCallErrors(state, [{ tool: 'record_npc_memory', npcId: 'mira', text: 'Was stabbed' }])).toEqual([
      expect.stringMatching(/mira is dead/),
    ]);
  });

  it.each([
    [
      'remembers before being created',
      [
        { tool: 'record_npc_memory', npcId: 'patron', text: 'Hi' },
        {
          tool: 'create_entity',
          entity: {
            kind: 'npc',
            id: 'patron',
            name: 'A patron',
            description: '',
            role: '',
            personality: '',
            motivations: '',
            knowledge: '',
          },
        },
      ],
    ],
    ['is killed twice', [kill, kill]],
  ] as [string, NarratorToolCall[]][])('refuses an NPC who %s in the same action', (_, calls) => {
    expect(npcCallErrors(regularIsFriendly, calls, stabbed)).toHaveLength(1);
  });

  it('needs a Skill Check against the victim that succeeded in this action', () => {
    expect(npcCallErrors(regularIsFriendly, [kill], { ...stabbed, targetId: 'regular' })).toHaveLength(1);
    expect(npcCallErrors(regularIsFriendly, [kill], stabbed)).toEqual([]);
  });
});

describe('the People drawer', () => {
  it('lists only the Significant NPCs the Character has met, with their Relationship and memories', () => {
    const begun = beginAdventure(wren, {
      ...skeleton,
      significantNpcs: [
        ...skeleton.significantNpcs,
        { ...skeleton.significantNpcs[0]!, id: 'sexton', name: 'The Sexton', locationId: 'chapel' },
      ],
    });
    if (!begun.ok) throw new Error(begun.errors.join('\n'));
    const opened = begun.state;
    const travelled = act(opened, [{ tool: 'move_to', locationId: 'chapel' }]).state;

    expect(peopleMet(opened).map((p) => p.name)).toEqual(['Mira Vell']);
    expect(peopleMet(travelled)).toEqual([
      expect.objectContaining({ name: 'Mira Vell', relationship: 'Neutral', memories: [], alive: true }),
      expect.objectContaining({ name: 'The Sexton' }),
    ]);
  });
});
