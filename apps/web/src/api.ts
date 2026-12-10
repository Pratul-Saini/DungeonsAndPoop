import type { AdventureView } from '@dap/server/api';

async function request(url: string, init?: RequestInit): Promise<AdventureView> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`The Narrator could not be reached (${res.status}).`);
  return res.json() as Promise<AdventureView>;
}

export const getAdventure = (id: string) => request(`/api/adventures/${id}`);

export const submitCustomAction = (id: string, text: string) =>
  request(`/api/adventures/${id}/actions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind: 'custom', text }),
  });
