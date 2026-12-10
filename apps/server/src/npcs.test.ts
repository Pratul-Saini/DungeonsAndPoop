import { describe, expect, it } from 'vitest';
import { ACTION_NOT_USED_UP } from './gameLoop.ts';
import { buildPrompt } from './narrator/prompt.ts';
import { ScriptedNarrator } from './narrator/scripted.ts';
import { createAdventure, ferryman, getAdventure, parseSse, startApp, submit } from './testing.ts';

const people = async (app: ReturnType<typeof startApp>, id: string) =>
  (await getAdventure(app, id)).people.map((p: { name: string; memories: string[] }) => [p.name, p.memories]);

describe('Significant NPCs', () => {
  it('are listed once met, and their memories reach the prompt while they are present', async () => {
    const tipped = {
      ...ferryman,
      toolCalls: [{ tool: 'record_npc_memory', npcId: 'hesk', text: 'Tipped me a silver' }],
    };
    const toInn = { ...ferryman, toolCalls: [{ tool: 'move_to', locationId: 'inn' }] };
    const narrator = new ScriptedNarrator([tipped, toInn, ferryman]);
    const app = startApp(narrator);
    const id = await createAdventure(app);

    await submit(app, id, 'I tip Hesk');
    expect(await people(app, id)).toEqual([['Hesk', ['Tipped me a silver']]]);

    await submit(app, id, 'I head for the inn');
    expect(buildPrompt(narrator.requests[1]!).user).toContain('Tipped me a silver');
    await submit(app, id, 'I order a drink');
    expect(await people(app, id)).toEqual([
      ['Mira Vell', []],
      ['Hesk', ['Tipped me a silver']],
    ]);
    expect(buildPrompt(narrator.requests[2]!).user).not.toContain('Tipped me a silver');
  });

  it('cannot be flattered into a better Relationship', async () => {
    const flattered = {
      ...ferryman,
      toolCalls: [{ tool: 'shift_relationship', npcId: 'hesk', step: 1, reason: 'Liked the compliment' }],
    };
    const narrator = new ScriptedNarrator([flattered, flattered]);
    const app = startApp(narrator);
    const id = await createAdventure(app);

    const events = parseSse((await submit(app, id, 'I tell Hesk he has a fine beard')).payload);

    expect(narrator.requests[1]?.retry?.errors).toEqual([expect.stringMatching(/only when this action earned it/)]);
    expect(events.at(-1)?.data).toMatchObject({ message: ACTION_NOT_USED_UP, actionConsumed: false });
    expect((await getAdventure(app, id)).people).toEqual([
      expect.objectContaining({ name: 'Hesk', relationship: 'Neutral', memories: [] }),
    ]);
  });
});
