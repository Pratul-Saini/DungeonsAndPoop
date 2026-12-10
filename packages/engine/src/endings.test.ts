import { describe, expect, it } from 'vitest';
import {
  apply,
  beginAdventure,
  contentErrors,
  endingSummary,
  journal,
  MAIN_QUEST_ID,
  type AdventureState,
  type NarratorToolCall,
} from './index.ts';
import { skeleton, wren } from './testing.ts';

const begun = beginAdventure(wren, skeleton);
if (!begun.ok) throw new Error(begun.errors.join('\n'));
const adventure = () => begun.state;

const act = (state: AdventureState, toolCalls: NarratorToolCall[]) =>
  apply(state, {
    type: 'resolvePlayerAction',
    action: { text: 'I press on', source: 'custom' },
    narration: 'The marsh holds its breath.',
    suggestedActions: [{ label: 'Look around' }],
    toolCalls,
    classification: 'guaranteed',
  }).state;

const mainQuest = (change: Partial<Extract<NarratorToolCall, { tool: 'update_quest' }>>): NarratorToolCall => ({
  tool: 'update_quest',
  questId: MAIN_QUEST_ID,
  reason: 'Because',
  ...change,
});

describe('Victory', () => {
  it('comes from completing the main quest, and its summary tells the path, level and side quests', () => {
    const withSideQuest = act(adventure(), [
      {
        tool: 'create_entity',
        entity: {
          kind: 'quest',
          id: 'eels',
          name: 'The Eel Trap',
          description: 'Mira wants the eel traps checked.',
          giverId: 'mira',
          tier: 'minor',
          objectives: [{ id: 'find', text: 'Find the traps' }],
        },
      },
    ]);
    const won = act(withSideQuest, [mainQuest({ status: 'Completed', pathId: 'bargain' })]);

    expect(won.ending).toBe('Victory');
    expect(endingSummary(won)).toMatchObject({
      path: 'Bargain with the Tidewarden',
      level: 2,
      sideQuests: [{ name: 'The Eel Trap', status: 'Active' }],
    });
  });
});

const ferry: NarratorToolCall = {
  tool: 'add_main_quest_path',
  path: { id: 'ferry', name: 'Take the ferry', description: 'Cross to the far bank before the tide.' },
  cost: 'crowns',
  reason: 'The ferryman knows another way',
};
const purse = { ...adventure(), character: { ...wren, crowns: 30 } };
const blocked = act(purse, [mainQuest({ blockPath: 'ring' })]);
const allBlocked = act(blocked, [mainQuest({ blockPath: 'bargain' })]);

describe('the extra main-quest path', () => {
  const offered = act(allBlocked, [ferry]);

  it.each([
    ['while a path is still open', blocked, ferry, /only once every path/],
    ['a second time', act(offered, [mainQuest({ blockPath: 'ferry' })]), ferry, /already been offered/],
    [
      'paid in crowns the Character does not have',
      { ...allBlocked, character: { ...allBlocked.character, crowns: 0 } },
      ferry,
      /costs 20 crowns/,
    ],
    ['paid with a Skill Check that was not passed', allBlocked, { ...ferry, cost: 'skillCheck' }, /Skill Check/],
  ] as const)('is refused %s', (_, state, call, error) => {
    expect(contentErrors(state, [call as NarratorToolCall])).toEqual([expect.stringMatching(error)]);
  });

  it('reopens the main quest for a price, and Failure follows only once it is blocked too', () => {
    expect(offered.ending).toBeUndefined();
    expect(offered.character.crowns).toBe(allBlocked.character.crowns - 20);
    expect(journal(offered).active[0]!.paths).toContainEqual(
      expect.objectContaining({ name: 'Take the ferry', status: 'open' }),
    );

    const failed = act(offered, [mainQuest({ blockPath: 'ferry' })]);
    expect(failed.ending).toBe('Failure');
    expect(journal(failed).failed).toEqual([expect.objectContaining({ main: true })]);
    expect(endingSummary(failed)!.notableChoices).toContain('Found a new way: Take the ferry');
  });
});
