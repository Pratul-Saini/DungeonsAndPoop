import { randomUUID } from 'node:crypto';
import {
  apply,
  beginAdventure,
  currentLocation,
  type AdventureEvent,
  type AdventureSkeleton,
  type Character,
  type PlayerAction,
} from '@dap/engine';
import type {
  AdventureCreationEvent,
  AdventureSummary,
  AdventureView,
  GenerationStep,
  LogEntry,
  PlayerActionEvent,
} from './api/schemas.ts';
import type { z, ZodError } from 'zod';
import { STEP_DEFINITIONS, type StepDefinition } from './narrator/generation.ts';
import {
  narratorResponseSchemaFor,
  type NarratorModel,
  type NarratorRequest,
  type NarratorResponse,
  type RejectedResponse,
} from './narrator/model.ts';
import type { AdventureStore, LibraryEntry, StoredAdventure } from './store.ts';

export const RECENT_EXCHANGES = 6;
// ADR-0003: the call budget per Player Action, spent here on one retry.
const MAX_NARRATOR_CALLS = 2;

export const ACTION_NOT_USED_UP = 'The Narrator lost the thread. Your action was not used up.';

export const GENERATION_FAILED =
  'The Narrator could not finish drafting your Adventure, so nothing was saved. Try again, or adjust your Character.';

// Saved only once every step has succeeded, so a failed generation leaves nothing half-made in the library.
export async function generateAdventure(
  character: Character,
  narrator: NarratorModel,
  store: AdventureStore,
  emit: (event: AdventureCreationEvent) => void,
): Promise<void> {
  let skeleton: Partial<AdventureSkeleton> = {};
  const run = async <T>(step: GenerationStep, definition: StepDefinition<T>) => {
    emit({ type: 'generationStep', step, status: 'working' });
    const value = await callWithOneRetry(
      (retry) => narrator.generate({ step, character, skeleton, ...(retry && { retry }) }),
      (raw) => validate(definition.schema, raw, (v) => definition.check(v, skeleton)),
      () => emit({ type: 'generationStep', step, status: 'retrying' }),
    );
    if (value === undefined) return undefined;
    const reveal = definition.reveal?.(value);
    emit({ type: 'generationStep', step, status: 'done', ...(reveal && { reveal }) });
    return value;
  };
  const fail = () => emit({ type: 'error', message: GENERATION_FAILED });

  const world = await run('world', STEP_DEFINITIONS.world);
  if (!world) return fail();
  skeleton = world;
  const quest = await run('quest', STEP_DEFINITIONS.quest);
  if (!quest) return fail();
  skeleton = { ...world, ...quest };
  const npcs = await run('npcs', STEP_DEFINITIONS.npcs);
  if (!npcs) return fail();
  const complete: AdventureSkeleton = { ...world, ...quest, ...npcs };
  skeleton = complete;

  const begun = beginAdventure(character, complete);
  // Each step already checked its part, so this means the steps and the engine disagree.
  if (!begun.ok) throw new Error(`Generated Skeleton was rejected: ${begun.errors.join('; ')}`);
  const opening = await run('opening', STEP_DEFINITIONS.opening);
  if (!opening) return fail();

  const { state, events } = apply(begun.state, { type: 'openAdventure', ...opening });
  const adventure: StoredAdventure = { id: randomUUID(), state, log: events.map(toLogEntry) };
  store.create(adventure, complete);
  emit({ type: 'adventureCreated', adventure: toView(adventure) });
}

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
  emit({ type: 'narratorStatus', status: 'thinking' });
  return callWithOneRetry(
    (retry) =>
      narrator.respond(
        { ...request, ...(retry && { retry }) },
        { narrationDelta: (text) => emit({ type: 'narrationDelta', text }) },
      ),
    (raw) => validate(schema, raw),
    () => emit({ type: 'narratorStatus', status: 'retrying' }),
  );
}

type Validated<T> = { ok: true; value: T } | { ok: false; errors: string[] };

// A rejected response is retried once with its errors, within the call budget.
async function callWithOneRetry<T>(
  call: (retry: RejectedResponse | undefined) => Promise<unknown>,
  check: (raw: unknown) => Validated<T>,
  onRetry: () => void,
): Promise<T | undefined> {
  let retry: RejectedResponse | undefined;
  for (let n = 1; n <= MAX_NARRATOR_CALLS; n++) {
    if (retry) onRetry();
    const raw = await call(retry);
    const result = check(raw);
    if (result.ok) return result.value;
    retry = { previousResponse: raw, errors: result.errors };
  }
  return undefined;
}

function validate<T>(schema: z.ZodType<T>, raw: unknown, rules: (value: T) => string[] = () => []): Validated<T> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: describeIssues(parsed.error) };
  const errors = rules(parsed.data);
  return errors.length ? { ok: false, errors } : { ok: true, value: parsed.data };
}

function describeIssues(error: ZodError): string[] {
  return error.issues.map((issue) => `${issue.path.join('.') || '(response)'}: ${issue.message}`);
}

export function toView({ id, state, log }: StoredAdventure): AdventureView {
  return {
    id,
    title: state.title,
    location: currentLocation(state).name,
    character: state.character,
    suggestedActions: state.suggestedActions,
    log,
  };
}

export function toSummary({ id, state, lastPlayedAt }: LibraryEntry): AdventureSummary {
  const { name, class: className, level } = state.character;
  return {
    id,
    title: state.title,
    character: { name, class: className, level },
    location: currentLocation(state).name,
    lastPlayedAt,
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
