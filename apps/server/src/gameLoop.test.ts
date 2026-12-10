import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { RECENT_EXCHANGES } from './gameLoop.ts';
import type { NarratorModel } from './narrator/model.ts';
import { ScriptedNarrator } from './narrator/scripted.ts';
import { AdventureStore } from './store.ts';

const ferryman = {
  narration: 'The ferryman spits into the marsh.',
  suggestedActions: [{ label: 'Press him for more' }, { label: 'Pay for passage' }],
  classification: 'guaranteed',
};
const { classification: _, ...unclassifiedFerryman } = ferryman;

const getAdventure = async (app: ReturnType<typeof buildApp>) =>
  (await app.inject({ method: 'GET', url: '/api/adventures/starter' })).json();

const statusSequence = (events: { type: string; data: any }[]) =>
  events
    .map((e) => (e.type === 'narratorStatus' ? `${e.type}:${e.data.status}` : e.type))
    .filter((type, i, all) => type !== all[i - 1]);

function parseSse(payload: string): { type: string; data: any }[] {
  return payload
    .split('\n\n')
    .filter((block) => block.trim())
    .map((block) => {
      const field = (name: string) =>
        block
          .split('\n')
          .find((line) => line.startsWith(`${name}: `))
          ?.slice(name.length + 2);
      return { type: field('event')!, data: JSON.parse(field('data')!) };
    });
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

const startApp = (narrator: NarratorModel, db = new DatabaseSync(':memory:')) =>
  buildApp({ narrator, store: new AdventureStore(db) });

const submit = (app: ReturnType<typeof buildApp>, text: string) =>
  app.inject({ method: 'POST', url: '/api/adventures/starter/actions', payload: { kind: 'custom', text } });

describe('submitting a custom Player Action', () => {
  it('streams the narration, then applies the log entries and state, and keeps them on the Adventure', async () => {
    const narrator = new ScriptedNarrator([ferryman]);
    const app = startApp(narrator);

    const res = await submit(app, 'I ask who rings the bell');

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/event-stream');
    const events = parseSse(res.payload);

    expect(statusSequence(events)).toEqual([
      'narratorStatus:thinking',
      'narrationDelta',
      'narratorStatus:enteringChanges',
      'logEntry',
      'stateApplied',
    ]);
    expect(
      events
        .filter((e) => e.type === 'narrationDelta')
        .map((e) => e.data.text)
        .join(''),
    ).toBe(ferryman.narration);

    expect(events.filter((e) => e.type === 'logEntry').map((e) => e.data.entry)).toEqual([
      { kind: 'action', text: 'I ask who rings the bell', source: 'custom' },
      { kind: 'narration', text: ferryman.narration },
    ]);
    const applied = events.at(-1)!.data.adventure;
    expect(applied.suggestedActions).toEqual(ferryman.suggestedActions);
    expect(narrator.requests[0]?.playerAction.text).toBe('I ask who rings the bell');

    const reloaded = await app.inject({ method: 'GET', url: '/api/adventures/starter' });
    expect(reloaded.json()).toEqual(applied);
  });

  it('rejects a second Player Action while the first is still in flight, and accepts one once it finishes', async () => {
    const narratorStarted = deferred();
    const firstNarration = deferred();
    const narrator = new ScriptedNarrator(async () => {
      if (narrator.requests.length === 1) {
        narratorStarted.resolve();
        await firstNarration.promise;
      }
      return ferryman;
    });
    const app = startApp(narrator);

    const first = submit(app, 'I ask who rings the bell');
    await narratorStarted.promise;

    const second = await submit(app, 'I ask again, louder');
    expect(second.statusCode).toBe(409);

    firstNarration.resolve();
    expect((await first).statusCode).toBe(200);
    expect((await submit(app, 'I pay for passage')).statusCode).toBe(200);
    expect(narrator.requests.map((r) => r.playerAction.text)).toEqual(['I ask who rings the bell', 'I pay for passage']);
  });
});

describe('what the Narrator is shown', () => {
  it('includes only the most recent exchanges, each from the Player Action through its narration', async () => {
    const narrator = new ScriptedNarrator(() => ferryman);
    const app = startApp(narrator);
    for (let i = 0; i <= RECENT_EXCHANGES; i++) await submit(app, `Action ${i}`);

    await submit(app, 'The latest action');

    const shown = narrator.requests.at(-1)!.recentExchanges;
    expect(shown[0]).toEqual({ kind: 'action', text: 'Action 1', source: 'custom' });
    expect(shown.at(-1)).toEqual({ kind: 'narration', text: ferryman.narration });
    expect(shown.filter((e) => e.kind === 'action')).toHaveLength(RECENT_EXCHANGES);
  });
});

describe('choosing a suggested action', () => {
  it('submits the suggestion as a Player Action, needing no classification', async () => {
    const narrator = new ScriptedNarrator([unclassifiedFerryman]);
    const app = startApp(narrator);
    const [, second] = (await getAdventure(app)).suggestedActions;

    const res = await app.inject({
      method: 'POST',
      url: '/api/adventures/starter/actions',
      payload: { kind: 'suggested', index: 1 },
    });

    expect(narrator.requests[0]?.playerAction).toEqual({ text: second.label, source: 'suggested' });
    expect(parseSse(res.payload).find((e) => e.type === 'logEntry')?.data.entry).toEqual({
      kind: 'action',
      text: second.label,
      source: 'suggested',
    });
  });

  it('rejects a choice that is not on offer', async () => {
    const narrator = new ScriptedNarrator([ferryman]);
    const app = startApp(narrator);

    const res = await app.inject({
      method: 'POST',
      url: '/api/adventures/starter/actions',
      payload: { kind: 'suggested', index: 3 },
    });

    expect(res.statusCode).toBe(409);
    expect(narrator.requests).toHaveLength(0);
  });
});

describe('invalid Narrator responses', () => {
  it('retries once with the validation errors, discarding the streamed narration of the rejected response', async () => {
    const narrator = new ScriptedNarrator([unclassifiedFerryman, ferryman]);
    const app = startApp(narrator);

    const events = parseSse((await submit(app, 'I ask who rings the bell')).payload);

    expect(statusSequence(events)).toEqual([
      'narratorStatus:thinking',
      'narrationDelta',
      'narratorStatus:retrying',
      'narrationDelta',
      'narratorStatus:enteringChanges',
      'logEntry',
      'stateApplied',
    ]);
    expect(narrator.requests[1]?.retry?.errors.join('\n')).toMatch(/classification/);
    expect((await getAdventure(app)).log.filter((e: any) => e.kind === 'narration')).toHaveLength(2);
  });

  it('gives up after a second invalid response within the two-call budget, without using up the action', async () => {
    const invalid = { narration: 'The ferryman', suggestedActions: [], toolCalls: [{ tool: 'start_scene', title: 'Ferry' }] };
    const narrator = new ScriptedNarrator([invalid, invalid, ferryman, ferryman]);
    const app = startApp(narrator);
    const before = await getAdventure(app);

    const failed = parseSse((await submit(app, 'I ask who rings the bell')).payload);

    expect(narrator.requests).toHaveLength(2);
    expect(failed.at(-1)).toMatchObject({ type: 'error', data: { actionConsumed: false } });
    expect(failed.some((e) => e.type === 'logEntry' || e.type === 'stateApplied')).toBe(false);
    expect(await getAdventure(app)).toEqual(before);
    expect(parseSse((await submit(app, 'I ask who rings the bell')).payload).at(-1)?.type).toBe('stateApplied');
  });
});

describe('autosave and resume', () => {
  it('resumes every Player Action after the server restarts on the same database', async () => {
    const db = new DatabaseSync(':memory:');
    const before = startApp(new ScriptedNarrator([ferryman, ferryman]), db);
    await submit(before, 'I ask who rings the bell');
    const last = parseSse((await submit(before, 'I pay for passage')).payload).at(-1)!.data.adventure;
    await before.close();

    const after = startApp(new ScriptedNarrator([]), db);
    const resumed = (await after.inject({ method: 'GET', url: '/api/adventures/starter' })).json();

    expect(resumed).toEqual(last);
  });
});
