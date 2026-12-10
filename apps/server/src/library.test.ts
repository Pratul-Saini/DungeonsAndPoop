import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { ScriptedNarrator } from './narrator/scripted.ts';
import { AdventureStore } from './store.ts';
import { createAdventure, ferryman, getAdventure, listAdventures, startApp, submit, wren } from './testing.ts';

describe('creating a Character', () => {
  it('starts a new Adventure in the starter world that the library lists and that can be resumed', async () => {
    const app = startApp(new ScriptedNarrator([]));

    const created = await app.inject({ method: 'POST', url: '/api/adventures', payload: wren });

    expect(created.statusCode).toBe(201);
    const adventure = created.json();
    expect(adventure.character).toMatchObject({ name: 'Wren Ashdown', class: 'Rogue', level: 1, resource: 'Stamina' });
    expect(adventure.log.at(-1).text).toContain('Wren Ashdown');
    expect(await listAdventures(app)).toEqual([
      {
        id: adventure.id,
        title: adventure.title,
        character: { name: 'Wren Ashdown', class: 'Rogue', level: 1 },
        location: adventure.location,
        lastPlayedAt: expect.any(String),
      },
    ]);
    expect(await getAdventure(app, adventure.id)).toEqual(adventure);
  });

  it('rejects an invalid point-buy allocation and saves nothing', async () => {
    const app = startApp(new ScriptedNarrator([]));

    const res = await app.inject({
      method: 'POST',
      url: '/api/adventures',
      payload: { ...wren, attributes: { ...wren.attributes, Dexterity: 9, Strength: 3 } },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().errors.join('\n')).toMatch(/Dexterity/);
    expect(await listAdventures(app)).toEqual([]);
  });
});

describe('the library', () => {
  it('lists the most recently played Adventure first, with when it was last played', async () => {
    const times = ['2026-12-01T10:00:00.000Z', '2026-12-02T10:00:00.000Z', '2026-12-03T10:00:00.000Z'];
    const store = new AdventureStore(new DatabaseSync(':memory:'), { now: () => new Date(times.shift()!) });
    const app = startApp(new ScriptedNarrator([ferryman]), store);
    const first = await createAdventure(app, { ...wren, name: 'Wren' });
    const second = await createAdventure(app, { ...wren, name: 'Bryn' });

    await submit(app, first, 'I ask who rings the bell');

    expect((await listAdventures(app)).map((a: any) => [a.id, a.lastPlayedAt])).toEqual([
      [first, '2026-12-03T10:00:00.000Z'],
      [second, '2026-12-02T10:00:00.000Z'],
    ]);
  });
});
