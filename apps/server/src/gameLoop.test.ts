import { describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { ScriptedNarrator } from './narrator/scripted.ts';

describe('submitting a custom Player Action', () => {
  it('logs the action and the Narrator’s narration, and keeps them on the Adventure', async () => {
    const narrator = new ScriptedNarrator([
      {
        narration: 'The ferryman spits into the marsh. "Nobody rings that bell, friend."',
        suggestedActions: [{ label: 'Press him for more' }, { label: 'Pay for passage' }],
      },
    ]);
    const app = buildApp({ narrator });

    const res = await app.inject({
      method: 'POST',
      url: '/api/adventures/starter/actions',
      payload: { kind: 'custom', text: 'I ask who rings the bell' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().log.slice(-2)).toEqual([
      { kind: 'action', text: 'I ask who rings the bell', source: 'custom' },
      { kind: 'narration', text: 'The ferryman spits into the marsh. "Nobody rings that bell, friend."' },
    ]);
    expect(res.json().suggestedActions).toEqual([{ label: 'Press him for more' }, { label: 'Pay for passage' }]);
    expect(narrator.requests[0]?.playerAction.text).toBe('I ask who rings the bell');

    const reloaded = await app.inject({ method: 'GET', url: '/api/adventures/starter' });
    expect(reloaded.json().log).toEqual(res.json().log);
  });
});
