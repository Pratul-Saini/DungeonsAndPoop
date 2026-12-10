import { apply, type AdventureEvent, type PlayerAction } from '@dap/engine';
import type { LogEntry } from './api/schemas.ts';
import { narratorResponseSchema, type NarratorModel } from './narrator/model.ts';
import type { StoredAdventure } from './store.ts';

const RECENT_LOG_ENTRIES = 12;

export async function takePlayerAction(
  adventure: StoredAdventure,
  playerAction: PlayerAction,
  narrator: NarratorModel,
): Promise<StoredAdventure> {
  const raw = await narrator.respond({
    adventure: adventure.state,
    recentLog: adventure.log.slice(-RECENT_LOG_ENTRIES),
    playerAction,
  });
  const response = narratorResponseSchema.parse(raw);

  const { state, events } = apply(adventure.state, {
    type: 'resolvePlayerAction',
    action: playerAction,
    narration: response.narration,
    suggestedActions: response.suggestedActions,
  });

  return { ...adventure, state, log: [...adventure.log, ...events.map(toLogEntry)] };
}

function toLogEntry(event: AdventureEvent): LogEntry {
  switch (event.type) {
    case 'playerActed':
      return { kind: 'action', text: event.text, source: event.source };
    case 'narrated':
      return { kind: 'narration', text: event.text };
  }
}
