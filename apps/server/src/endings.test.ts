import { describe, expect, it } from 'vitest';
import { ScriptedNarrator } from './narrator/scripted.ts';
import { createAdventure, ferryman, getAdventure, listAdventures, startApp, submit } from './testing.ts';

const won = {
  ...ferryman,
  toolCalls: [
    {
      tool: 'update_quest',
      questId: 'main-quest',
      status: 'Completed',
      pathId: 'bargain',
      reason: 'The Tidewarden took the song',
    },
  ],
};
const epilogue = { narration: 'The bell never tolled again, and the marsh forgot your name.' };

describe('an Ending', () => {
  it('makes one epilogue call, then opens read-only on its epilogue and summary', async () => {
    const narrator = new ScriptedNarrator([won, epilogue]);
    const app = startApp(narrator);
    const id = await createAdventure(app);

    await submit(app, id, 'I sing for the Tidewarden');

    expect(narrator.requests).toHaveLength(2);
    expect(narrator.requests[1]!.ending).toBe('Victory');
    const view = await getAdventure(app, id);
    expect(view.ending).toEqual({
      kind: 'Victory',
      epilogue: epilogue.narration,
      summary: {
        path: 'Bargain with the Tidewarden',
        level: 2,
        notableChoices: [],
        sideQuests: [],
      },
    });
    expect((await submit(app, id, 'I keep singing')).statusCode).toBe(409);
    const command = await app.inject({
      method: 'POST',
      url: `/api/adventures/${id}/commands`,
      payload: { type: 'spendAttributePoint', attribute: 'Strength' },
    });
    expect(command.statusCode).toBe(409);
    expect(await listAdventures(app)).toEqual([expect.objectContaining({ id, ending: 'Victory' })]);
  });

  it('still ends when the epilogue call fails, without calling again', async () => {
    const narrator = new ScriptedNarrator([won, { nonsense: true }, { nonsense: true }]);
    const app = startApp(narrator);
    const id = await createAdventure(app);

    await submit(app, id, 'I sing for the Tidewarden');

    expect(narrator.requests).toHaveLength(3);
    const view = await getAdventure(app, id);
    expect(view.ending).toMatchObject({ kind: 'Victory', summary: { path: 'Bargain with the Tidewarden' } });
    expect(view.ending.epilogue).toBeUndefined();
  });
});
