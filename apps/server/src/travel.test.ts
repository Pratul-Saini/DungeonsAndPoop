import { describe, expect, it } from 'vitest';
import { buildPrompt } from './narrator/prompt.ts';
import { ScriptedNarrator } from './narrator/scripted.ts';
import { createAdventure, ferryman, getAdventure, parseSse, startApp, submit } from './testing.ts';

const toInn = { ...ferryman, toolCalls: [{ tool: 'move_to', locationId: 'inn' }] };
const UNDISCOVERED = ['chapel', 'The Drowned Chapel', 'crypt', "The Tidewarden's Crypt"];

describe('travelling', () => {
  it('shows the Player only the locations discovered so far, the current one and the Chronicle', async () => {
    const app = startApp(new ScriptedNarrator([toInn]));
    const id = await createAdventure(app);

    const events = parseSse((await submit(app, id, 'I head for the inn')).payload);
    const view = await getAdventure(app, id);

    expect(events.filter((e) => e.type === 'logEntry').map((e) => e.data.entry.kind)).toContain('scene');
    expect(view.location).toBe('The Gull & Lantern');
    expect(view.map).toEqual({
      currentLocationId: 'inn',
      locations: [
        expect.objectContaining({ id: 'ferry', name: 'Saltmarsh Ferry', connections: ['inn'] }),
        expect.objectContaining({ id: 'inn', name: 'The Gull & Lantern', connections: ['ferry'] }),
      ],
    });
    expect(view.chronicle).toEqual(['The Adventure began at Saltmarsh Ferry.', 'Discovered The Gull & Lantern.']);
    for (const hidden of UNDISCOVERED) expect(JSON.stringify(view)).not.toContain(hidden);
  });

  it('feeds the Chronicle into the next prompt', async () => {
    const narrator = new ScriptedNarrator([toInn, ferryman]);
    const app = startApp(narrator);
    const id = await createAdventure(app);

    await submit(app, id, 'I head for the inn');
    await submit(app, id, 'I order a drink');

    expect(buildPrompt(narrator.requests[1]!).user).toContain('Discovered The Gull & Lantern.');
  });

  it('sends a move along no known connection back to the Narrator, and applies nothing of it', async () => {
    const narrator = new ScriptedNarrator([
      { ...ferryman, toolCalls: [{ tool: 'move_to', locationId: 'crypt' }] },
      ferryman,
    ]);
    const app = startApp(narrator);
    const id = await createAdventure(app);

    await submit(app, id, 'I dive straight for the crypt');

    expect(narrator.requests[1]?.retry?.errors).toEqual([expect.stringContaining('"crypt" is not connected')]);
    expect((await getAdventure(app, id)).map.currentLocationId).toBe('ferry');
  });
});
