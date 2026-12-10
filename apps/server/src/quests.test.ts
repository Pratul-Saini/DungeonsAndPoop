import { describe, expect, it } from 'vitest';
import { buildPrompt } from './narrator/prompt.ts';
import { ScriptedNarrator } from './narrator/scripted.ts';
import { createAdventure, ferryman, getAdventure, startApp, submit } from './testing.ts';

const taken = {
  ...ferryman,
  toolCalls: [
    {
      tool: 'create_entity',
      entity: {
        kind: 'quest',
        id: 'lost-oar',
        name: 'The Lost Oar',
        description: 'Hesk’s good oar drifted into the reeds.',
        giverId: 'hesk',
        tier: 'minor',
        objectives: [{ id: 'find', text: 'Find the oar in the reeds' }],
      },
    },
  ],
};
const done = {
  ...ferryman,
  toolCalls: [
    {
      tool: 'update_quest',
      questId: 'lost-oar',
      completeObjective: 'find',
      status: 'Completed',
      reason: 'Returned the oar',
    },
  ],
};

describe('a side quest', () => {
  it('is entered in the Journal when taken on, reaches the prompt, and pays its reward once completed', async () => {
    const narrator = new ScriptedNarrator([taken, done]);
    const app = startApp(narrator);
    const id = await createAdventure(app);

    await submit(app, id, 'I offer to find Hesk’s oar');
    const accepted = await getAdventure(app, id);
    expect(accepted.journal.active.map((q: { name: string }) => q.name)).toEqual(['Silence the Bell', 'The Lost Oar']);
    expect(accepted.changedDrawers).toContain('journal');

    await submit(app, id, 'I hand Hesk his oar');
    expect(buildPrompt(narrator.requests[1]!).user).toContain('Find the oar in the reeds');
    const after = await getAdventure(app, id);
    expect(after.journal.completed).toEqual([
      expect.objectContaining({
        name: 'The Lost Oar',
        objectives: [{ text: 'Find the oar in the reeds', done: true }],
      }),
    ]);
    expect(after.character).toMatchObject({ xp: 40, crowns: 20 });
  });
});
