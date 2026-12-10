import type {
  AdventureSummary,
  AdventureView,
  CharacterCreationRequest,
  PlayerActionEvent,
  PlayerActionRequest,
} from '@dap/server/api';

export async function getAdventure(id: string): Promise<AdventureView> {
  const res = await fetch(`/api/adventures/${id}`);
  if (!res.ok) throw new Error(`The Narrator could not be reached (${res.status}).`);
  return res.json() as Promise<AdventureView>;
}

// EventSource can't POST, so the SSE stream is read from fetch.
export async function submitPlayerAction(
  id: string,
  action: PlayerActionRequest,
  onEvent: (event: PlayerActionEvent) => void,
): Promise<void> {
  const res = await fetch(`/api/adventures/${id}/actions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(action),
  });
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message ?? `The Narrator could not be reached (${res.status}).`);
  }

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  let finished = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop()!;
    for (const block of blocks) {
      const data = block.split('\n').find((line) => line.startsWith('data: '));
      if (!data) continue;
      const event = JSON.parse(data.slice('data: '.length)) as PlayerActionEvent;
      finished ||= event.type === 'stateApplied' || event.type === 'error';
      onEvent(event);
    }
  }
  if (!finished) throw new Error('The Narrator was interrupted. Your action was not used up.');
}

export async function listAdventures(): Promise<AdventureSummary[]> {
  const res = await fetch('/api/adventures');
  if (!res.ok) throw new Error(`The library could not be reached (${res.status}).`);
  return res.json() as Promise<AdventureSummary[]>;
}

export async function createAdventure(character: CharacterCreationRequest): Promise<AdventureView> {
  const res = await fetch('/api/adventures', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(character),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { message?: string; errors?: string[] } | null;
    throw new Error(body?.errors?.join(' ') || body?.message || `The Adventure could not be started (${res.status}).`);
  }
  return res.json() as Promise<AdventureView>;
}
