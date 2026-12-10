import type {
  AdventureCreationEvent,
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

  const finished = await readEvents<PlayerActionEvent>(res.body, onEvent, (e) => e.type === 'stateApplied' || e.type === 'error');
  if (!finished) throw new Error('The Narrator was interrupted. Your action was not used up.');
}

// Resolves whether a final event arrived before the stream closed.
async function readEvents<E>(
  body: NonNullable<Response['body']>,
  onEvent: (event: E) => void,
  isFinal: (event: E) => boolean,
): Promise<boolean> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  let finished = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return finished;
    buffer += value;
    const blocks = buffer.split('\n\n');
    buffer = blocks.pop()!;
    for (const block of blocks) {
      const data = block.split('\n').find((line) => line.startsWith('data: '));
      if (!data) continue;
      const event = JSON.parse(data.slice('data: '.length)) as E;
      finished ||= isFinal(event);
      onEvent(event);
    }
  }
}

export async function listAdventures(): Promise<AdventureSummary[]> {
  const res = await fetch('/api/adventures');
  if (!res.ok) throw new Error(`The library could not be reached (${res.status}).`);
  return res.json() as Promise<AdventureSummary[]>;
}

export async function createAdventure(
  character: CharacterCreationRequest,
  onEvent: (event: AdventureCreationEvent) => void,
): Promise<void> {
  const res = await fetch('/api/adventures', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(character),
  });
  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as { message?: string; errors?: string[] } | null;
    throw new Error(body?.errors?.join(' ') || body?.message || `The Adventure could not be started (${res.status}).`);
  }
  const finished = await readEvents<AdventureCreationEvent>(
    res.body,
    onEvent,
    (e) => e.type === 'adventureCreated' || e.type === 'error',
  );
  if (!finished) throw new Error('The Narrator was interrupted while drafting your Adventure. Nothing was saved.');
}
