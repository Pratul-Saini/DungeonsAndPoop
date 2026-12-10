import { DatabaseSync } from 'node:sqlite';
import { CLASSES, type Dice } from '@dap/engine';
import { buildApp } from './app.ts';
import type { CharacterCreationRequest } from './api/schemas.ts';
import type { NarratorModel } from './narrator/model.ts';
import { AdventureStore } from './store.ts';

export type App = ReturnType<typeof buildApp>;

export const ferryman = {
  narration: 'The ferryman spits into the marsh.',
  suggestedActions: [{ label: 'Press him for more' }, { label: 'Pay for passage' }],
  classification: 'guaranteed',
};

export const wren: CharacterCreationRequest = {
  name: 'Wren Ashdown',
  description: 'Slight, quick, with ink-stained fingers.',
  background: 'Raised by smugglers on the marsh.',
  class: 'Rogue',
  attributes: CLASSES.Rogue.recommendedSpread,
};

export const startApp = (
  narrator: NarratorModel,
  store = new AdventureStore(new DatabaseSync(':memory:')),
  dice?: Dice,
) => buildApp({ narrator, store, ...(dice && { dice }) });

export async function createAdventure(app: App, character: CharacterCreationRequest = wren): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/adventures', payload: character });
  const created = parseSse(res.payload).find((e) => e.type === 'adventureCreated');
  if (!created) throw new Error(`Could not create an Adventure: ${res.payload}`);
  return created.data.adventure.id;
}

export const getAdventure = async (app: App, id: string) =>
  (await app.inject({ method: 'GET', url: `/api/adventures/${id}` })).json();

export const listAdventures = async (app: App) => (await app.inject({ method: 'GET', url: '/api/adventures' })).json();

export const submit = (app: App, id: string, text: string) =>
  app.inject({ method: 'POST', url: `/api/adventures/${id}/actions`, payload: { kind: 'custom', text } });

export function parseSse(payload: string): { type: string; data: any }[] {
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
