import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { ScriptedNarrator } from './narrator/scripted.ts';
import { AdventureStore } from './store.ts';
import { createAdventure, ferryman, getAdventure, startApp, submit, type App } from './testing.ts';

const command = (app: App, id: string, payload: object) =>
  app.inject({ method: 'POST', url: `/api/adventures/${id}/commands`, payload });

describe('submitting a Direct Command', () => {
  it('applies it at once without the Narrator, returns the snapshot and autosaves it', async () => {
    const db = new DatabaseSync(':memory:');
    const narrator = new ScriptedNarrator([]);
    const app = startApp(narrator, new AdventureStore(db));
    const id = await createAdventure(app);

    const res = await command(app, id, { type: 'unequip', item: 'Leather Armor' });

    expect(res.statusCode).toBe(200);
    const snapshot = res.json();
    expect(snapshot.sheet.equipped).toEqual({ weapon: 'Dagger' });
    expect(snapshot.changedDrawers).toEqual(['character']);
    expect(narrator.requests).toHaveLength(0);
    const restarted = startApp(new ScriptedNarrator([]), new AdventureStore(db));
    expect(await getAdventure(restarted, id)).toEqual(snapshot);
  });

  it('refuses a command the rules do not allow, with a reason, and changes nothing', async () => {
    const app = startApp(new ScriptedNarrator([]));
    const id = await createAdventure(app);
    const before = await getAdventure(app, id);

    const res = await command(app, id, { type: 'equip', item: 'Vorpal Blade' });

    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/Vorpal Blade/);
    expect(await getAdventure(app, id)).toEqual(before);
  });

  it('is rejected while a Player Action is in flight, so the action cannot overwrite it', async () => {
    let release!: () => void;
    const narrating = new Promise<void>((r) => (release = r));
    let started!: () => void;
    const narratorStarted = new Promise<void>((r) => (started = r));
    const app = startApp(
      new ScriptedNarrator(async () => {
        started();
        await narrating;
        return ferryman;
      }),
    );
    const id = await createAdventure(app);

    const action = submit(app, id, 'I ask who rings the bell');
    await narratorStarted;
    const res = await command(app, id, { type: 'discard', item: 'Dagger' });
    release();
    await action;

    expect(res.statusCode).toBe(409);
    expect((await getAdventure(app, id)).character.inventory.map((i: { name: string }) => i.name)).toContain('Dagger');
  });
});

describe('opening a drawer', () => {
  it('clears its change marker and keeps it cleared', async () => {
    const app = startApp(new ScriptedNarrator([]));
    const id = await createAdventure(app);
    await command(app, id, { type: 'unequip', item: 'Leather Armor' });

    const res = await app.inject({ method: 'POST', url: `/api/adventures/${id}/drawers/character/opened` });

    expect(res.json().changedDrawers).toEqual([]);
    expect((await getAdventure(app, id)).changedDrawers).toEqual([]);
  });
});
