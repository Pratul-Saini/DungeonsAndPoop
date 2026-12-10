import { randomUUID } from 'node:crypto';
import {
  announceSkillCheck,
  apply,
  beginAdventure,
  characterSheet,
  combatView,
  contentErrors,
  customCombatActionErrors,
  fleeCheck,
  inCombat,
  currentLocation,
  isLocked,
  outcomeErrors,
  resolveRound,
  rollSkillCheck,
  travelErrors,
  discoveredMap,
  peopleMet,
  journal,
  describeCombatChoice,
  merchantsHere,
  restOffer,
  endingSummary,
  type AdventureEvent,
  type AdventureSkeleton,
  type AdventureState,
  type Character,
  type CombatChoice,
  type Dice,
  type PlayerAction,
  type ResolvedRound,
  type RolledSkillCheck,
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
  epilogueSchema,
  narratorResponseSchema,
  narratorResponseSchemaFor,
  type NarratorModel,
  type NarratorRequest,
  type NarratorResponse,
  type RejectedResponse,
} from './narrator/model.ts';
import type { AdventureStore, LibraryEntry, StoredAdventure } from './store.ts';

export const RECENT_EXCHANGES = 6;
// Each Narrator call (ADR-0003) may be retried once with its validation errors.
const MAX_ATTEMPTS = 2;

export const ACTION_NOT_USED_UP = 'The Narrator lost the thread. Your action was not used up.';
export const FAILED_ROLL_STANDS =
  'The Narrator lost the thread. Your action was not used up, but the failed roll stands: that attribute is locked against that target for now.';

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
  { narrator, store, dice }: { narrator: NarratorModel; store: AdventureStore; dice: Dice },
  emit: (event: PlayerActionEvent) => void,
): Promise<void> {
  const notUsedUp = () => emit({ type: 'error', message: ACTION_NOT_USED_UP, actionConsumed: false });
  const request: NarratorRequest = {
    adventure: adventure.state,
    recentExchanges: recentExchanges(adventure.log),
    playerAction,
  };
  const announce = (response: NarratorResponse) =>
    announceSkillCheck(adventure.state, { action: playerAction, ...response });

  const fighting = inCombat(adventure.state);
  const first = await narrate(request, narrator, emit, (response) => {
    const announced = announce(response);
    return [
      ...(announced.ok ? [] : announced.errors),
      ...customCombatActionErrors(adventure.state, response.classification, response.toolCalls),
      ...travelErrors(adventure.state, response.toolCalls),
      ...contentErrors(adventure.state, response.toolCalls),
    ];
  });
  if (!first) return notUsedUp();

  let final = first;
  let skillCheck;
  const announced = announce(first);
  if (announced.ok && announced.check) {
    emit({ type: 'skillCheckAnnounced', check: announced.check });
    const check = rollSkillCheck(announced.check, dice);
    emit({ type: 'skillCheckResolved', check });
    // In Combat the check is the Character's turn, so this one call also describes the Round it settles.
    const combatRound = fighting ? describeRound(resolveRound(adventure.state, { type: 'custom', check })) : undefined;
    const second = await narrate(
      { ...request, skillCheck: check, ...(combatRound && { combatRound }) },
      narrator,
      emit,
      (r) => [
        ...outcomeErrors(check, r.toolCalls),
        ...customCombatActionErrors(adventure.state, first.classification, r.toolCalls),
        ...travelErrors(adventure.state, r.toolCalls),
        // With the first response's calls, which are applied before these.
        ...contentErrors(adventure.state, [...first.toolCalls, ...r.toolCalls], check),
      ],
    );
    if (!second) {
      const kept = keepFailedRoll(adventure, check, store, emit);
      return kept ? undefined : notUsedUp();
    }
    skillCheck = { leadIn: first.narration, leadInToolCalls: first.toolCalls, check };
    final = second;
  }

  // Only once the narration is complete, so numbers never contradict text still being read.
  emit({ type: 'narratorStatus', status: 'enteringChanges' });
  const { state, events } = apply(adventure.state, {
    type: 'resolvePlayerAction',
    action: playerAction,
    narration: final.narration,
    suggestedActions: final.suggestedActions,
    toolCalls: final.toolCalls,
    classification: first.classification,
    ...(skillCheck && { skillCheck }),
  });
  await commit(adventure, state, events, { narrator, store }, emit);
}

export const ROLL_STANDS = 'The Narrator lost the thread, but the roll stands: the Round is entered as it fell.';

export const ROUND_ONLY_DESCRIBED =
  'A Combat Round is only described: propose no tool calls, the engine has applied everything.';

// The engine resolves the Round first, so the Narrator's one call (ADR-0003) only describes it.
export async function takeCombatRound(
  adventure: StoredAdventure,
  choice: CombatChoice,
  { narrator, store, dice }: { narrator: NarratorModel; store: AdventureStore; dice: Dice },
  emit: (event: PlayerActionEvent) => void,
): Promise<void> {
  let fleeRoll;
  if (choice.type === 'flee') {
    const announced = fleeCheck(adventure.state);
    emit({ type: 'skillCheckAnnounced', check: announced });
    fleeRoll = rollSkillCheck(announced, dice);
    emit({ type: 'skillCheckResolved', check: fleeRoll });
  }
  const resolved = resolveRound(
    adventure.state,
    fleeRoll ? { type: 'flee', check: fleeRoll } : (choice as Exclude<CombatChoice, { type: 'flee' }>),
  );
  const request: NarratorRequest = {
    adventure: adventure.state,
    recentExchanges: recentExchanges(adventure.log),
    playerAction: { text: describeCombatChoice(adventure.state, choice), source: 'combat' },
    combatRound: describeRound(resolved),
  };
  const narrated = await narrate(request, narrator, emit, (r) => (r.toolCalls.length ? [ROUND_ONLY_DESCRIBED] : []));
  if (!narrated && !fleeRoll) return emit({ type: 'error', message: ACTION_NOT_USED_UP, actionConsumed: false });
  // A roll the Player has seen cannot be taken back, so the Round stands with its ledger as the account.
  const described = narrated ?? {
    narration: resolved.results.join(' '),
    suggestedActions: adventure.state.suggestedActions,
  };

  emit({ type: 'narratorStatus', status: 'enteringChanges' });
  const { state, events } = apply(adventure.state, {
    type: 'resolveCombatRound',
    choice,
    ...(fleeRoll && { fleeCheck: fleeRoll }),
    narration: described.narration,
    suggestedActions: described.suggestedActions,
  });
  await commit(adventure, state, events, { narrator, store }, emit);
  if (!narrated) emit({ type: 'error', message: ROLL_STANDS, actionConsumed: true });
}

export const REST_ONLY_DESCRIBED =
  'A rest is only described: propose no tool calls, the engine has applied everything.';

// The engine has already checked the rest is allowed, so the Narrator's one call (ADR-0003) only describes it.
export async function takeRest(
  adventure: StoredAdventure,
  { narrator, store }: { narrator: NarratorModel; store: AdventureStore },
  emit: (event: PlayerActionEvent) => void,
): Promise<void> {
  const request: NarratorRequest = {
    adventure: adventure.state,
    recentExchanges: recentExchanges(adventure.log),
    playerAction: { text: `Rest at ${currentLocation(adventure.state).name}`, source: 'rest' },
  };
  const narrated = await narrate(request, narrator, emit, (r) => (r.toolCalls.length ? [REST_ONLY_DESCRIBED] : []));
  if (!narrated) return emit({ type: 'error', message: ACTION_NOT_USED_UP, actionConsumed: false });
  emit({ type: 'narratorStatus', status: 'enteringChanges' });
  const { state, events } = apply(adventure.state, {
    type: 'rest',
    narration: narrated.narration,
    suggestedActions: narrated.suggestedActions,
  });
  await commit(adventure, state, events, { narrator, store }, emit);
}

const describeRound = ({ round, results, outcome }: ResolvedRound) => ({ round, results, ...(outcome && { outcome }) });

async function commit(
  adventure: StoredAdventure,
  state: AdventureState,
  events: AdventureEvent[],
  { narrator, store }: { narrator: NarratorModel; store: AdventureStore },
  emit: (event: PlayerActionEvent) => void,
): Promise<void> {
  const entries = events.map(toLogEntry);
  store.save(adventure.id, state, entries);
  const next = { ...adventure, state, log: [...adventure.log, ...entries] };
  for (const entry of entries) emit({ type: 'logEntry', entry });
  emit({ type: 'stateApplied', adventure: toView(next) });
  if (state.ending && !adventure.state.ending) await writeEpilogue(next, events, { narrator, store }, emit);
}

// The Ending's one Narrator call. If it fails, the Adventure stays ended, with its summary but no epilogue.
async function writeEpilogue(
  adventure: StoredAdventure,
  events: AdventureEvent[],
  { narrator, store }: { narrator: NarratorModel; store: AdventureStore },
  emit: (event: PlayerActionEvent) => void,
): Promise<void> {
  // Every Command that can end an Adventure starts with the action that did it.
  const acted = events.find((e) => e.type === 'playerActed')!;
  const request: NarratorRequest = {
    adventure: adventure.state,
    recentExchanges: recentExchanges(adventure.log),
    playerAction: { text: acted.text, source: acted.source },
    ending: adventure.state.ending!,
  };
  emit({ type: 'narratorStatus', status: 'thinking' });
  // The action is already entered, so a Narrator that throws must not be reported as the action failing.
  const written = await callWithOneRetry(
    (retry) =>
      narrator.respond(
        { ...request, ...(retry && { retry }) },
        { narrationDelta: (text) => emit({ type: 'narrationDelta', text }) },
      ),
    (raw) => validate(epilogueSchema, raw),
    () => emit({ type: 'narratorStatus', status: 'retrying' }),
  ).catch(() => undefined);
  if (!written) return;
  const { state } = apply(adventure.state, { type: 'writeEpilogue', epilogue: written.narration });
  store.save(adventure.id, state);
  emit({ type: 'stateApplied', adventure: toView({ ...adventure, state }) });
}

// Nothing of the action is applied, except a failed roll's lock, so a Narrator failure cannot erase a bad roll.
// Returns whether a lock was kept, having then told the Player so.
function keepFailedRoll(
  adventure: StoredAdventure,
  rolledCheck: RolledSkillCheck,
  store: AdventureStore,
  emit: (event: PlayerActionEvent) => void,
): boolean {
  const { state } = apply(adventure.state, { type: 'abandonPlayerAction', rolledCheck });
  if (!isLocked(state, rolledCheck)) return false;
  store.save(adventure.id, state);
  emit({ type: 'stateApplied', adventure: toView({ ...adventure, state }) });
  emit({ type: 'error', message: FAILED_ROLL_STANDS, actionConsumed: false });
  return true;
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
  rules: (response: NarratorResponse) => string[],
): Promise<NarratorResponse | undefined> {
  // The classification was settled by the call that requested the Skill Check.
  const schema = request.skillCheck ? narratorResponseSchema : narratorResponseSchemaFor(request.playerAction.source);
  emit({ type: 'narratorStatus', status: 'thinking' });
  return callWithOneRetry(
    (retry) =>
      narrator.respond(
        { ...request, ...(retry && { retry }) },
        { narrationDelta: (text) => emit({ type: 'narrationDelta', text }) },
      ),
    (raw) => validate(schema, raw, rules),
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
  for (let n = 1; n <= MAX_ATTEMPTS; n++) {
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
  const combat = combatView(state);
  const rest = restOffer(state);
  return {
    id,
    title: state.title,
    location: currentLocation(state).name,
    character: state.character,
    sheet: characterSheet(state.character),
    map: discoveredMap(state),
    people: peopleMet(state),
    journal: journal(state),
    chronicle: state.chronicle,
    changedDrawers: state.changedDrawers,
    suggestedActions: state.suggestedActions,
    ...(combat && { combat }),
    merchants: merchantsHere(state),
    ...(rest && { rest }),
    ...(state.ending && {
      ending: {
        kind: state.ending,
        ...(state.epilogue !== undefined && { epilogue: state.epilogue }),
        summary: endingSummary(state)!,
      },
    }),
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
    ...(state.ending && { ending: state.ending }),
  };
}

function toLogEntry(event: AdventureEvent): LogEntry {
  switch (event.type) {
    case 'playerActed':
      return { kind: 'action', text: event.text, source: event.source };
    case 'sceneStarted':
      return { kind: 'scene', title: event.title };
    case 'narrated':
      return event.refusal
        ? { kind: 'narration', text: event.text, refusal: true }
        : { kind: 'narration', text: event.text };
    case 'skillChecked':
      return { kind: 'skillCheck', check: event.check };
    case 'stateChanged':
      return { kind: 'stateChange', changes: event.changes };
    case 'combatStarted':
      return { kind: 'combatStarted', enemies: event.enemies };
    case 'roundResolved':
      return { kind: 'round', round: event.round, events: event.results };
    case 'levelledUp':
      return { kind: 'levelUp', level: event.level, changes: event.changes };
  }
}
