import { apply, type AdventureEvent, type PlayerAction } from '@dap/engine';
import type { AdventureView, LogEntry, PlayerActionEvent } from './api/schemas.ts';
import { narratorResponseSchema, type NarratorModel } from './narrator/model.ts';
import type { AdventureStore, StoredAdventure } from './store.ts';

const RECENT_LOG_ENTRIES = 12;

export async function takePlayerAction(
  adventure: StoredAdventure,
  playerAction: PlayerAction,
  narrator: NarratorModel,
  store: AdventureStore,
  emit: (event: PlayerActionEvent) => void,
): Promise<void> {
  emit({ type: 'narratorStatus', status: 'thinking' });
  const raw = await narrator.respond(
    { adventure: adventure.state, recentLog: adventure.log.slice(-RECENT_LOG_ENTRIES), playerAction },
    { narrationDelta: (text) => emit({ type: 'narrationDelta', text }) },
  );
  const response = narratorResponseSchema.parse(raw);

  // Only once the narration is complete, so numbers never contradict text still being read.
  emit({ type: 'narratorStatus', status: 'enteringChanges' });
  const { state, events } = apply(adventure.state, {
    type: 'resolvePlayerAction',
    action: playerAction,
    narration: response.narration,
    suggestedActions: response.suggestedActions,
  });
  const entries = events.map(toLogEntry);
  store.recordPlayerAction(adventure.id, state, entries);
  const next = { ...adventure, state, log: [...adventure.log, ...entries] };

  for (const entry of entries) emit({ type: 'logEntry', entry });
  emit({ type: 'stateApplied', adventure: toView(next) });
}

export function toView({ id, state, log }: StoredAdventure): AdventureView {
  return {
    id,
    title: state.title,
    location: state.location,
    character: state.character,
    suggestedActions: state.suggestedActions,
    log,
  };
}

function toLogEntry(event: AdventureEvent): LogEntry {
  switch (event.type) {
    case 'playerActed':
      return { kind: 'action', text: event.text, source: event.source };
    case 'narrated':
      return { kind: 'narration', text: event.text };
  }
}
