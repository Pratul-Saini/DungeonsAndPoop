import type {
  AdventureCreationEvent,
  AdventureSummary,
  AdventureView,
  CharacterCreationRequest,
  DirectCommandRequest,
  DrawerName,
  PlayerActionEvent,
  PlayerActionRequest,
} from '@dap/server/api';

export async function getAdventure(id: string): Promise<AdventureView> {
  const res = await fetch(`/api/adventures/${id}`);
  if (!res.ok) throw new Error(`The Narrator could not be reached (${res.status}).`);
  return res.json() as Promise<AdventureView>;
}

// Resolves the updated snapshot, or the reason the rules refused the command.
export async function submitDirectCommand(
  id: string,
  command: DirectCommandRequest,
): Promise<{ ok: true; adventure: AdventureView } | { ok: false; message: string }> {
  const res = await fetch(`/api/adventures/${id}/commands`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(command),
  });
  if (res.ok) return { ok: true, adventure: (await res.json()) as AdventureView };
  const body = (await res.json().catch(() => null)) as { message?: string } | null;
  return { ok: false, message: body?.message ?? `The sheets could not be reached (${res.status}).` };
}

export async function markDrawerOpened(id: string, drawer: DrawerName): Promise<AdventureView | null> {
  const res = await fetch(`/api/adventures/${id}/drawers/${drawer}/opened`, { method: 'POST' });
  return res.ok ? ((await res.json()) as AdventureView) : null;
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

  const finished = await readEvents<PlayerActionEvent>(
    res.body,
    onEvent,
    (e) => e.type === 'stateApplied' || e.type === 'error',
  );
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
