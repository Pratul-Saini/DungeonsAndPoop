import { describe, expect, it } from 'vitest';
import { BALANCE } from '@dap/engine';
import { buildPrompt } from './narrator/prompt.ts';
import { ScriptedNarrator } from './narrator/scripted.ts';
import { createAdventure, ferryman, getAdventure, parseSse, startApp, submit, type App } from './testing.ts';

const toInn = { ...ferryman, toolCalls: [{ tool: 'move_to', locationId: 'inn' }] };
const sleep = { narration: 'You sleep under the eaves.', suggestedActions: [{ label: 'Rise' }, { label: 'Eat' }] };

const command = (app: App, id: string, payload: object) =>
  app.inject({ method: 'POST', url: `/api/adventures/${id}/commands`, payload });
const restAt = (app: App, id: string) =>
  app.inject({ method: 'POST', url: `/api/adventures/${id}/actions`, payload: { kind: 'rest' } });

describe('trading', () => {
  it('is offered only where the merchant is, and buying applies at once without the Narrator', async () => {
    const narrator = new ScriptedNarrator([toInn]);
    const app = startApp(narrator);
    const id = await createAdventure(app);
    expect((await getAdventure(app, id)).merchants).toEqual([]);
    expect((await command(app, id, { type: 'buy', merchantId: 'mira', item: 'Elixir' })).statusCode).toBe(400);

    await submit(app, id, 'I head for the inn');
    const [mira] = (await getAdventure(app, id)).merchants;
    const potion = mira.wares.find((w: { item: { name: string } }) => w.item.name === 'Healing Potion');
    const res = await command(app, id, { type: 'buy', merchantId: 'mira', item: 'Healing Potion' });

    expect(res.statusCode).toBe(200);
    expect(res.json().character.crowns).toBe(BALANCE.startingCrowns - potion.price.total);
    expect(narrator.requests).toHaveLength(1);
  });
});

describe('resting', () => {
  it('is refused away from a Safe Location without calling the Narrator', async () => {
    const narrator = new ScriptedNarrator([]);
    const app = startApp(narrator);
    const id = await createAdventure(app);

    const res = await restAt(app, id);

    expect(res.statusCode).toBe(409);
    expect(res.json().message).toMatch(/Safe Location/);
    expect(narrator.requests).toHaveLength(0);
  });

  it('at an inn is narrated, charges lodging and is chronicled', async () => {
    const narrator = new ScriptedNarrator([toInn, sleep]);
    const app = startApp(narrator);
    const id = await createAdventure(app);
    await submit(app, id, 'I head for the inn');

    const events = parseSse((await restAt(app, id)).payload);
    const view = await getAdventure(app, id);

    expect(events.map((e) => e.type)).toContain('stateApplied');
    expect(view.character.crowns).toBe(BALANCE.startingCrowns - BALANCE.lodging);
    expect(view.chronicle.at(-1)).toMatch(/Rested at The Gull & Lantern/);
    expect(buildPrompt(narrator.requests[1]!).user).toMatch(/rest/i);
  });
});
