import { apply, type AdventureEvent, type PlayerAction } from '@dap/engine';
import type { AdventureView, LogEntry, PlayerActionEvent } from './api/schemas.ts';
import type { ZodError } from 'zod';
import {
  narratorResponseSchemaFor,
  type NarratorModel,
  type NarratorRequest,
  type NarratorResponse,
} from './narrator/model.ts';
import type { AdventureStore, StoredAdventure } from './store.ts';

export const RECENT_EXCHANGES = 6;
// ADR-0003: the call budget per Player Action, spent here on one retry.
const MAX_NARRATOR_CALLS = 2;

export const ACTION_NOT_USED_UP = 'The Narrator lost the thread. Your action was not used up.';

export async function takePlayerAction(
  adventure: StoredAdventure,
  playerAction: PlayerAction,
  narrator: NarratorModel,
  store: AdventureStore,
  emit: (event: PlayerActionEvent) => void,
): Promise<void> {
  const response = await narrate(
    { adventure: adventure.state, recentExchanges: recentExchanges(adventure.log), chronicle: [], playerAction },
    narrator,
    emit,
  );
  if (!response) {
    emit({ type: 'error', message: ACTION_NOT_USED_UP, actionConsumed: false });
    return;
  }

  // Only once the narration is complete, so numbers never contradict text still being read.
  emit({ type: 'narratorStatus', status: 'enteringChanges' });
  const { state, events } = apply(adventure.state, {
    type: 'resolvePlayerAction',
    action: playerAction,
    narration: response.narration,
    suggestedActions: response.suggestedActions,
    toolCalls: response.toolCalls,
    classification: response.classification,
  });
  const entries = events.map(toLogEntry);
  store.recordPlayerAction(adventure.id, state, entries);
  const next = { ...adventure, state, log: [...adventure.log, ...entries] };

  for (const entry of entries) emit({ type: 'logEntry', entry });
  emit({ type: 'stateApplied', adventure: toView(next) });
}

// Older history reaches the Narrator only through the Chronicle (ADR-0003).
function recentExchanges(log: LogEntry[]): LogEntry[] {
  const actionStarts = log.flatMap((entry, i) => (entry.kind === 'action' ? [i] : []));
  return log.slice(actionStarts.at(-RECENT_EXCHANGES) ?? 0);
}

async function narrate(
  request: NarratorRequest,
  narrator: NarratorModel,
  emit: (event: PlayerActionEvent) => void,
): Promise<NarratorResponse | undefined> {
  const schema = narratorResponseSchemaFor(request.playerAction.source);
  for (let call = 1; call <= MAX_NARRATOR_CALLS; call++) {
    emit({ type: 'narratorStatus', status: request.retry ? 'retrying' : 'thinking' });
    const raw = await narrator.respond(request, { narrationDelta: (text) => emit({ type: 'narrationDelta', text }) });
    const result = schema.safeParse(raw);
    if (result.success) return result.data;
    request = { ...request, retry: { previousResponse: raw, errors: describeIssues(result.error) } };
  }
  return undefined;
}

function describeIssues(error: ZodError): string[] {
  return error.issues.map((issue) => `${issue.path.join('.') || '(response)'}: ${issue.message}`);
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
    case 'sceneStarted':
      return { kind: 'scene', title: event.title };
    case 'narrated':
      return event.refusal ? { kind: 'narration', text: event.text, refusal: true } : { kind: 'narration', text: event.text };
  }
}
