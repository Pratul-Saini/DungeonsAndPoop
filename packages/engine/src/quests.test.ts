import { describe, expect, it } from 'vitest';
import {
  allPathsBlocked,
  apply,
  beginAdventure,
  contentErrors,
  journal,
  MAIN_QUEST_ID,
  type AdventureState,
  type NarratorToolCall,
  type SideQuestIdentity,
} from './index.ts';
import { skeleton, wren } from './testing.ts';

const begun = beginAdventure(wren, skeleton);
if (!begun.ok) throw new Error(begun.errors.join('\n'));
const adventure = () => begun.state;

const act = (state: AdventureState, toolCalls: NarratorToolCall[]) =>
  apply(state, {
    type: 'resolvePlayerAction',
    action: { text: 'I talk to Mira', source: 'custom' },
    narration: 'Mira nods.',
    suggestedActions: [{ label: 'Look around' }],
    toolCalls,
    classification: 'guaranteed',
  });

const eelTrap: SideQuestIdentity = {
  kind: 'quest',
  id: 'eels',
  name: 'The Eel Trap',
  description: 'Mira wants the eel traps checked.',
  giverId: 'mira',
  tier: 'minor',
  objectives: [
    { id: 'find', text: 'Find the traps' },
    { id: 'empty', text: 'Empty them' },
  ],
};
const withQuest = (change: Partial<SideQuestIdentity>): NarratorToolCall => ({
  tool: 'create_entity',
  entity: { ...eelTrap, ...change },
});
const eels = withQuest({});

describe('a side quest', () => {
  it('is taken on as Active with its objectives, and completing it pays its reward and is chronicled', () => {
    const taken = act(adventure(), [eels]).state;
    expect(journal(taken).active).toContainEqual(
      expect.objectContaining({
        name: 'The Eel Trap',
        objectives: [
          { text: 'Find the traps', done: false },
          { text: 'Empty them', done: false },
        ],
      }),
    );

    const found = act(taken, [
      { tool: 'update_quest', questId: 'eels', completeObjective: 'find', reason: 'Spotted the floats' },
    ]).state;
    const { state, events } = act(found, [
      {
        tool: 'update_quest',
        questId: 'eels',
        completeObjective: 'empty',
        status: 'Completed',
        reason: 'Brought back a full basket',
      },
    ]);

    expect(journal(state).completed).toEqual([expect.objectContaining({ name: 'The Eel Trap' })]);
    expect(state.character).toMatchObject({ xp: wren.xp + 40, crowns: wren.crowns + 10 });
    expect(state.chronicle.at(-1)).toBe('Completed the quest The Eel Trap: Brought back a full basket.');
    expect(events.at(-1)).toEqual({
      type: 'stateChanged',
      changes: ['Objective done: Empty them', 'Quest completed: The Eel Trap', 'XP 0 → 40', 'Crowns 10 → 20'],
    });
  });
});

const update = (
  questId: string,
  change: Partial<Extract<NarratorToolCall, { tool: 'update_quest' }>>,
): NarratorToolCall => ({
  tool: 'update_quest',
  questId,
  reason: 'Because',
  ...change,
});

describe('updating a quest', () => {
  const taken = act(adventure(), [eels]).state;
  const found = act(taken, [update('eels', { completeObjective: 'find' })]).state;
  const completed = act(found, [update('eels', { completeObjective: 'empty', status: 'Completed' })]).state;
  const failed = act(taken, [update('eels', { status: 'Failed' })]).state;

  it.each([
    ['an unknown quest', taken, [update('herons', { status: 'Completed' })], /no quest "herons"/],
    ['a Completed quest made Failed', completed, [update('eels', { status: 'Failed' })], /already Completed/],
    ['a Failed quest made Completed', failed, [update('eels', { status: 'Completed' })], /already Failed/],
    ['an objective it does not have', taken, [update('eels', { completeObjective: 'sell' })], /no objective "sell"/],
    ['an objective already done', found, [update('eels', { completeObjective: 'find' })], /already done/],
    [
      'a quest completed with objectives left',
      found,
      [update('eels', { status: 'Completed' })],
      /still has objectives to do: "empty"/,
    ],
    [
      'a quest updated twice in one action',
      taken,
      [update('eels', { completeObjective: 'find' }), update('eels', { completeObjective: 'empty' })],
      /at most once per Player Action/,
    ],
    [
      'progress on a quest taken on in this same action',
      adventure(),
      [eels, update('eels', { completeObjective: 'find' })],
      /same action/,
    ],
    ['a major quest with too little to do', adventure(), [withQuest({ tier: 'major' })], /at least 3 objectives/],
    [
      'a quest from someone who is not here',
      adventure(),
      [withQuest({ giverId: 'tidewarden' })],
      /living Significant NPC here/,
    ],
    [
      'a fourth side quest in hand',
      ['a', 'b', 'c'].reduce((s, id) => act(s, [withQuest({ id })]).state, adventure()),
      [withQuest({ id: 'd' })],
      /3 side quests in hand/,
    ],
    ['the main quest made Failed', adventure(), [update(MAIN_QUEST_ID, { status: 'Failed' })], /block its paths/],
    [
      'the main quest completed without a path',
      adventure(),
      [update(MAIN_QUEST_ID, { status: 'Completed' })],
      /which path/,
    ],
    [
      'the main quest completed by a blocked path',
      act(adventure(), [update(MAIN_QUEST_ID, { blockPath: 'ring' })]).state,
      [update(MAIN_QUEST_ID, { status: 'Completed', pathId: 'ring' })],
      /"ring" is blocked/,
    ],
  ] as const)('refuses %s', (_, state, calls, error) => {
    expect(contentErrors(state, [...calls])).toEqual([expect.stringMatching(error)]);
  });

  it('ticks off and adds objectives, which are chronicled', () => {
    const { state } = act(taken, [
      update('eels', { completeObjective: 'find', addObjective: { id: 'pay', text: 'Collect from Mira' } }),
    ]);

    expect(journal(state).active.find((q) => q.id === 'eels')?.objectives).toEqual([
      { text: 'Find the traps', done: true },
      { text: 'Empty them', done: false },
      { text: 'Collect from Mira', done: false },
    ]);
    expect(state.chronicle.slice(-2)).toEqual([
      'The Eel Trap: Find the traps, done.',
      'The Eel Trap: a new task, Collect from Mira.',
    ]);
  });

  it('fails a side quest without paying anything', () => {
    expect(journal(failed).failed).toEqual([expect.objectContaining({ name: 'The Eel Trap' })]);
    expect(failed.character).toEqual(taken.character);
  });
});

describe('the main quest', () => {
  it('is completed by any open path, which is marked taken', () => {
    const { state } = act(adventure(), [update(MAIN_QUEST_ID, { status: 'Completed', pathId: 'bargain' })]);

    expect(journal(state).completed).toEqual([
      expect.objectContaining({
        main: true,
        paths: [
          expect.objectContaining({ status: 'open' }),
          expect.objectContaining({ name: 'Bargain with the Tidewarden', status: 'taken' }),
        ],
      }),
    ]);
    expect(state.character.xp).toBe(150);
  });

  it('is known to have every path blocked once the last one closes', () => {
    const oneBlocked = act(adventure(), [
      update(MAIN_QUEST_ID, { blockPath: 'ring', reason: 'The bell cracked' }),
    ]).state;
    const bothBlocked = act(oneBlocked, [update(MAIN_QUEST_ID, { blockPath: 'bargain' })]).state;

    expect(oneBlocked.chronicle.at(-1)).toBe(
      'The way to Silence the Bell by Ring the bell is closed: The bell cracked.',
    );
    expect([allPathsBlocked(oneBlocked), allPathsBlocked(bothBlocked)]).toEqual([false, true]);
  });
});
