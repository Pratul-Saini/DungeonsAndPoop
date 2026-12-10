import { describe, expect, it } from 'vitest';
import type { GenerationRequest } from './narrator/model.ts';
import { ScriptedNarrator } from './narrator/scripted.ts';
import { drownedBell } from './narrator/scriptedWorld.ts';
import { listAdventures, parseSse, startApp, wren } from './testing.ts';

const generating = (generation: (request: GenerationRequest) => unknown) => {
  const narrator = new ScriptedNarrator([], { generation });
  return { narrator, app: startApp(narrator) };
};

const create = async (app: ReturnType<typeof startApp>) =>
  parseSse((await app.inject({ method: 'POST', url: '/api/adventures', payload: wren })).payload);

const progress = (events: { type: string; data: any }[]) =>
  events.filter((e) => e.type === 'generationStep').map((e) => `${e.data.step}:${e.data.status}`);

const byStep = (overrides: Partial<Record<GenerationRequest['step'], unknown[]>>) => {
  const remaining = structuredClone(overrides);
  return (request: GenerationRequest) => remaining[request.step]?.shift() ?? drownedBell[request.step];
};

const disconnectedWorld = {
  ...drownedBell.world,
  locations: drownedBell.world.locations.map((l) =>
    l.id === 'crypt' ? { ...l, connections: [] } : { ...l, connections: l.connections.filter((c) => c !== 'crypt') },
  ),
};

describe('generating an Adventure Skeleton', () => {
  it('reveals each step as it completes, then opens the Adventure at the starting location', async () => {
    const { app, narrator } = generating(byStep({}));

    const events = await create(app);

    expect(progress(events)).toEqual([
      'world:working',
      'world:done',
      'quest:working',
      'quest:done',
      'npcs:working',
      'npcs:done',
      'opening:working',
      'opening:done',
    ]);
    expect(events.find((e) => e.data.step === 'quest' && e.data.status === 'done')?.data.reveal).toContain(
      drownedBell.quest.boss.name,
    );
    expect(narrator.generationRequests[0]?.character).toMatchObject({
      class: 'Rogue',
      background: wren.background,
      description: wren.description,
    });

    const created = events.at(-1)!;
    expect(created.type).toBe('adventureCreated');
    const { adventure } = created.data;
    expect(adventure).toMatchObject({
      title: drownedBell.world.title,
      location: 'Saltmarsh Ferry',
      suggestedActions: drownedBell.opening.suggestedActions,
    });
    expect(adventure.log).toEqual([
      { kind: 'scene', title: 'Saltmarsh Ferry' },
      { kind: 'narration', text: drownedBell.opening.narration },
    ]);
    expect((await listAdventures(app)).map((a: any) => a.id)).toEqual([adventure.id]);
  });

  it('retries a step once with its validation errors and goes on when the retry is valid', async () => {
    const { app, narrator } = generating(byStep({ world: [disconnectedWorld] }));

    const events = await create(app);

    expect(progress(events).slice(0, 3)).toEqual(['world:working', 'world:retrying', 'world:done']);
    const retried = narrator.generationRequests[1]!;
    expect(retried.step).toBe('world');
    expect(retried.retry?.errors.join('\n')).toMatch(/crypt.*cannot be reached/);
    expect(events.at(-1)?.type).toBe('adventureCreated');
  });

  it('stops with a clear error and saves nothing when a step is invalid twice, and can be tried again', async () => {
    const unplacedNpcs = {
      significantNpcs: drownedBell.npcs.significantNpcs.map((npc) => ({ ...npc, locationId: 'nowhere' })),
    };
    const { app, narrator } = generating(byStep({ npcs: [unplacedNpcs, unplacedNpcs] }));

    const failed = await create(app);

    expect(progress(failed).at(-1)).toBe('npcs:retrying');
    expect(failed.at(-1)).toMatchObject({ type: 'error', data: { message: expect.stringMatching(/try again/i) } });
    expect(narrator.generationRequests.map((r) => r.step)).not.toContain('opening');
    expect(await listAdventures(app)).toEqual([]);

    expect((await create(app)).at(-1)?.type).toBe('adventureCreated');
  });
});
