import { starterAdventure, type AdventureState } from '@dap/engine';
import type { LogEntry } from './api/schemas.ts';

export interface StoredAdventure {
  id: string;
  state: AdventureState;
  log: LogEntry[];
}

export const STARTER_ADVENTURE_ID = 'starter';

// In-memory until SQLite persistence lands.
export class AdventureStore {
  private readonly adventures = new Map<string, StoredAdventure>();

  constructor() {
    const state = starterAdventure();
    this.save({
      id: STARTER_ADVENTURE_ID,
      state,
      log: [
        { kind: 'scene', title: 'The Toll at Dusk' },
        {
          kind: 'narration',
          text: `Fog rolls off the marsh as ${state.character.name} reaches ${state.location}. Somewhere beneath the water, a bell tolls that no one has rung in forty years.`,
        },
      ],
    });
  }

  get(id: string): StoredAdventure | undefined {
    return this.adventures.get(id);
  }

  save(adventure: StoredAdventure): void {
    this.adventures.set(adventure.id, adventure);
  }
}
