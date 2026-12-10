import type { Dice } from '@dap/engine';
import { describe, expect, it } from 'vitest';
import { ScriptedNarrator } from './narrator/scripted.ts';
import { createAdventure, ferryman, getAdventure, startApp, submit } from './testing.ts';

describe('levelling up', () => {
  it('enters a level-up inset in the log, and the points it grants are spent by Direct Command', async () => {
    const dice: Dice = () => 18;
    const narrator = new ScriptedNarrator([
      {
        narration: 'You set your shoulder to the capstan.',
        suggestedActions: [{ label: 'Push' }, { label: 'Give up' }],
        toolCalls: [
          {
            tool: 'request_skill_check',
            targetId: 'capstan',
            attribute: 'Strength',
            difficulty: 'Hard',
            situationalModifier: 0,
            reason: '',
          },
        ],
        classification: 'uncertain',
      },
      { ...ferryman, toolCalls: [{ tool: 'propose_reward', tier: 'major', reason: 'Raised the ferry chain' }] },
    ]);
    const app = startApp(narrator, undefined, dice);
    const id = await createAdventure(app);

    await submit(app, id, 'I heave the ferry chain up');

    const levelled = await getAdventure(app, id);
    expect(levelled.character).toMatchObject({ level: 2, attributePoints: 2 });
    expect(levelled.log.at(-1)).toMatchObject({ kind: 'levelUp', level: 2 });

    const res = await app.inject({
      method: 'POST',
      url: `/api/adventures/${id}/commands`,
      payload: { type: 'spendAttributePoint', attribute: 'Strength' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().character).toMatchObject({ attributePoints: 1, attributes: { Strength: 5 } });
  });
});
