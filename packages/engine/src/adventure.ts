import type { Character } from './character.ts';
import { applyContent, contentErrors, type Container, type Enemy, type EntityIdentity } from './content.ts';
import { markChangedDrawers, type Drawer } from './drawers.ts';
import {
  BALANCE,
  type Attribute,
  type ConsequenceKind,
  type ConsequenceTier,
  type Difficulty,
  type Relationship,
  type Item,
  type RewardTier,
} from './rulebook.ts';
import type { Boss, SignificantNpc, SkeletonLocation } from './skeleton.ts';
import { applyExtraPath, applyQuestCall, type ExtraPathCost, type Quest, type QuestStatus } from './quests.ts';
import { settleRetryLocks, type RetryLock } from './retryLocks.ts';
import type { RolledSkillCheck } from './skillCheck.ts';
import { travelErrors } from './travel.ts';
import { applyNpcCall, meetPresentNpcs } from './npcs.ts';
import { settleLevel } from './levelling.ts';
import { rest } from './resting.ts';
import { settleEnding, type Ending } from './endings.ts';
import {
  combatChoiceErrors,
  customCombatActionErrors,
  describeCombatChoice,
  inCombat,
  resolveRound,
  startCombat,
  type CharacterAction,
  type Combat,
  type CombatChoice,
  type ResolvedRound,
} from './combat.ts';

export type ActionSource = 'suggested' | 'custom' | 'combat' | 'rest';

export interface CheckHint {
  targetId: string;
  attribute: Attribute;
  difficulty: Difficulty;
}

export interface PlayerAction {
  text: string;
  source: ActionSource;
  // The check a chosen suggestion promised, which binds the Narrator.
  check?: CheckHint;
}

export interface SuggestedAction {
  label: string;
  check?: CheckHint;
  // Set by the engine when the check's approach has already failed here.
  locked?: boolean;
}

export type Classification = 'guaranteed' | 'uncertain' | 'impossible';

// Proposals from the Narrator; the engine decides whether and how they apply.
export type NarratorToolCall =
  | { tool: 'start_scene'; title: string }
  | { tool: 'move_to'; locationId: string }
  | {
      tool: 'request_skill_check';
      targetId: string;
      attribute: Attribute;
      difficulty: Difficulty;
      situationalModifier: number;
      reason: string;
    }
  | { tool: 'propose_consequence'; tier: ConsequenceTier; kind: ConsequenceKind; reason: string }
  | { tool: 'create_entity'; entity: EntityIdentity }
  // Between the Character ("character") and a container at the current location.
  | { tool: 'transfer_item'; item: string; from: string; to: string }
  | { tool: 'propose_reward'; tier: RewardTier; reason: string }
  | { tool: 'shift_relationship'; npcId: string; step: 1 | -1; reason: string }
  | { tool: 'record_npc_memory'; npcId: string; text: string }
  | { tool: 'kill_npc'; npcId: string; reason: string }
  | { tool: 'start_combat'; enemyIds: string[] }
  | {
      tool: 'update_quest';
      questId: string;
      reason: string;
      completeObjective?: string;
      addObjective?: { id: string; text: string };
      status?: Exclude<QuestStatus, 'Active'>;
      // The main-quest path that completed it, or one that can no longer be taken.
      pathId?: string;
      blockPath?: string;
    }
  // Offered once, when every main-quest path is blocked; it costs a passed Skill Check or crowns.
  | {
      tool: 'add_main_quest_path';
      path: { id: string; name: string; description: string };
      cost: ExtraPathCost;
      reason: string;
    };

export interface Location extends Omit<SkeletonLocation, 'connections'> {
  connections: string[];
  discovered: boolean;
}

export interface Npc extends SignificantNpc {
  relationship: Relationship;
  // What the NPC remembers of the Character, in their own words.
  memories: string[];
  alive: boolean;
  // Set once the Character has shared a location with them, so the People drawer spoils no one.
  met: boolean;
  // A merchant's wares, set when first met and kept from then on.
  stock?: Item[];
}

export interface World {
  premise: string;
  locations: Location[];
  // The main quest first, then side quests in the order they were taken on.
  quests: Quest[];
  boss: Boss & { level: number };
  npcs: Npc[];
  // Created during play and kept, so the world does not shift under the Character.
  enemies: Enemy[];
  containers: Container[];
}

export interface AdventureState {
  title: string;
  locationId: string;
  character: Character;
  suggestedActions: SuggestedAction[];
  retryLocks: RetryLock[];
  world: World;
  // The Narrator's long-term memory, written by the engine alone (ADR-0003).
  chronicle: string[];
  // Drawers whose contents changed since the Player last opened them.
  changedDrawers: Drawer[];
  combat?: Combat;
  // Set once the Adventure is over; nothing more can be done in it.
  ending?: Ending;
  // The Narrator's one closing call, drawn from the Chronicle.
  epilogue?: string;
}

export type Command =
  | {
      type: 'resolvePlayerAction';
      action: PlayerAction;
      narration: string;
      suggestedActions: SuggestedAction[];
      toolCalls?: NarratorToolCall[];
      classification?: Classification;
      // The first Narrator response, which led up to the Skill Check rolled before this narration.
      skillCheck?: { leadIn: string; leadInToolCalls?: NarratorToolCall[]; check: RolledSkillCheck };
    }
  // The Round is resolved by the engine; the Narrator only describes it.
  | {
      type: 'resolveCombatRound';
      choice: CombatChoice;
      // Rolled by the game loop when the choice is to flee.
      fleeCheck?: RolledSkillCheck;
      narration: string;
      suggestedActions: SuggestedAction[];
    }
  // Resolved by the engine; the Narrator only describes it.
  | { type: 'rest'; narration: string; suggestedActions: SuggestedAction[] }
  // The action is not used up, but a failed roll the Player has already seen still stands.
  | { type: 'abandonPlayerAction'; rolledCheck?: RolledSkillCheck }
  // The Narrator's one call after an Ending.
  | { type: 'writeEpilogue'; epilogue: string }
  | {
      type: 'openAdventure';
      narration: string;
      suggestedActions: SuggestedAction[];
      toolCalls?: NarratorToolCall[];
    };

export type AdventureEvent =
  | { type: 'playerActed'; text: string; source: ActionSource }
  | { type: 'sceneStarted'; title: string }
  | { type: 'narrated'; text: string; refusal?: boolean }
  | { type: 'skillChecked'; check: RolledSkillCheck }
  | { type: 'combatStarted'; enemies: string[] }
  | { type: 'roundResolved'; round: number; results: string[] }
  | { type: 'levelledUp'; level: number; changes: string[] }
  // Entered after the narration, so numbers never contradict text still being read.
  | { type: 'stateChanged'; changes: string[] };

export interface ApplyResult {
  state: AdventureState;
  events: AdventureEvent[];
}

export function apply(state: AdventureState, command: Command): ApplyResult {
  const applied = applyCommand(state, command);
  const settled = settleLevel(applied.state);
  const levelled = { ...settled, state: settleEnding(settled.state) };
  if (!levelled.events.length) return { ...applied, state: levelled.state };
  // A Scene opened by the outcome follows the level-up, which belongs to the moment just ended.
  const sceneAt = applied.events.at(-1)?.type === 'sceneStarted' ? -1 : applied.events.length;
  return {
    state: markChangedDrawers(state, settleRetryLocks(levelled.state)),
    events: [...applied.events.slice(0, sceneAt), ...levelled.events, ...applied.events.slice(sceneAt)],
  };
}

function applyCommand(state: AdventureState, command: Command): ApplyResult {
  switch (command.type) {
    case 'resolvePlayerAction': {
      // A finished Combat stays on show only until the Character moves on.
      if (state.combat?.outcome) state = { ...state, combat: undefined };
      const acted: AdventureEvent = { type: 'playerActed', text: command.action.text, source: command.action.source };
      if (command.classification === 'impossible') {
        return { state, events: [acted, { type: 'narrated', text: command.narration, refusal: true }] };
      }
      const { skillCheck } = command;
      if (inCombat(state)) {
        if (!skillCheck) throw new Error('A custom Combat action needs a rolled Skill Check.');
        return customCombatAction(state, { ...command, skillCheck });
      }
      // The game loop sends invalid content back to the Narrator, so reaching here with any is a bug.
      const [error] = contentErrors(
        state,
        [...(skillCheck?.leadInToolCalls ?? []), ...(command.toolCalls ?? [])],
        skillCheck?.check,
      );
      if (error) throw new Error(error);
      const leadIn = applyToolCalls(
        { ...state, suggestedActions: command.suggestedActions },
        skillCheck?.leadInToolCalls,
      );
      const checked = skillCheck ? chronicleCheck(leadIn.state, skillCheck.check) : leadIn.state;
      const outcome = applyToolCalls(checked, command.toolCalls);
      outcome.state = meetPresentNpcs(outcome.state);
      const changes = [
        ...leadIn.changes,
        ...outcome.changes,
        ...describeChanges(state.character, outcome.state.character),
      ];
      return {
        state: markChangedDrawers(state, settleRetryLocks(outcome.state, skillCheck?.check)),
        events: [
          acted,
          ...leadIn.events,
          ...(skillCheck
            ? [
                { type: 'narrated' as const, text: skillCheck.leadIn },
                { type: 'skillChecked' as const, check: skillCheck.check },
              ]
            : []),
          ...outcome.events,
          { type: 'narrated', text: command.narration },
          ...(changes.length ? [{ type: 'stateChanged' as const, changes }] : []),
        ],
      };
    }
    case 'resolveCombatRound': {
      // The game loop refuses an invalid choice before calling the Narrator, so reaching here with one is a bug.
      const { choice, fleeCheck } = command;
      const [error] = combatChoiceErrors(state, choice);
      if (error) throw new Error(error);
      if (choice.type === 'flee' && !fleeCheck) throw new Error('Fleeing needs a rolled Skill Check.');
      const action: CharacterAction = choice.type === 'flee' ? { type: 'flee', check: fleeCheck! } : choice;
      const resolved = resolveRound(state, action);
      const next = settleRetryLocks({ ...resolved.state, suggestedActions: command.suggestedActions });
      return {
        state: markChangedDrawers(state, next),
        events: [
          { type: 'playerActed', text: describeCombatChoice(state, choice), source: 'combat' },
          ...(fleeCheck ? [{ type: 'skillChecked' as const, check: fleeCheck }] : []),
          { type: 'narrated', text: command.narration },
          ...roundEvents(state, resolved),
        ],
      };
    }
    case 'rest': {
      const rested = rest(state.combat?.outcome ? { ...state, combat: undefined } : state);
      const next = settleRetryLocks({ ...rested.state, suggestedActions: command.suggestedActions });
      return {
        state: markChangedDrawers(state, next),
        events: [
          { type: 'playerActed', text: `Rest at ${currentLocation(state).name}`, source: 'rest' },
          { type: 'narrated', text: command.narration },
          ...(rested.changes.length ? [{ type: 'stateChanged' as const, changes: rested.changes }] : []),
        ],
      };
    }
    case 'abandonPlayerAction': {
      const { rolledCheck } = command;
      return {
        state: settleRetryLocks(rolledCheck ? chronicleCheck(state, rolledCheck) : state, rolledCheck),
        events: [],
      };
    }
    case 'writeEpilogue':
      if (!state.ending || state.epilogue !== undefined)
        throw new Error('Only a newly ended Adventure takes an epilogue.');
      return { state: { ...state, epilogue: command.epilogue }, events: [] };
    case 'openAdventure': {
      // Arriving at the starting location opens a Scene even if the Narrator named none.
      const { events: scenes } = applyToolCalls(state, command.toolCalls);
      const began = addToChronicle(state, `The Adventure began at ${currentLocation(state).name}.`);
      return {
        state: settleRetryLocks({ ...began, suggestedActions: command.suggestedActions }),
        events: [...withArrivalScene(state, scenes), { type: 'narrated', text: command.narration }],
      };
    }
  }
}

// The Skill Check is the Character's turn; the Narrator's second call has already described the whole Round.
function customCombatAction(
  state: AdventureState,
  command: Extract<Command, { type: 'resolvePlayerAction' }> & {
    skillCheck: NonNullable<Extract<Command, { type: 'resolvePlayerAction' }>['skillCheck']>;
  },
): ApplyResult {
  const { skillCheck, action } = command;
  const [error] = customCombatActionErrors(state, command.classification, [
    ...(skillCheck.leadInToolCalls ?? []),
    ...(command.toolCalls ?? []),
  ]);
  if (error) throw new Error(error);
  const resolved = resolveRound(chronicleCheck(state, skillCheck.check), { type: 'custom', check: skillCheck.check });
  // A consequence lands after the Round, and never on a Character it has already felled.
  const outcome =
    resolved.outcome === 'defeat'
      ? { state: resolved.state, events: [], changes: [] }
      : applyToolCalls(resolved.state, command.toolCalls);
  const next = settleRetryLocks({ ...outcome.state, suggestedActions: command.suggestedActions }, skillCheck.check);
  return {
    state: markChangedDrawers(state, next),
    events: [
      { type: 'playerActed', text: action.text, source: action.source },
      { type: 'narrated', text: skillCheck.leadIn },
      { type: 'skillChecked', check: skillCheck.check },
      { type: 'narrated', text: command.narration },
      ...roundEvents(state, resolved),
      ...(outcome.changes.length ? [{ type: 'stateChanged' as const, changes: outcome.changes }] : []),
    ],
  };
}

function roundEvents(state: AdventureState, resolved: ResolvedRound): AdventureEvent[] {
  const rewards = resolved.state.combat?.rewards ?? [];
  return [
    { type: 'roundResolved', round: resolved.round, results: resolved.results },
    ...(rewards.length ? [{ type: 'stateChanged' as const, changes: rewards }] : []),
    // Ending a Combat opens a Scene; a Defeat ends the Adventure instead.
    ...(resolved.outcome === 'victory' || resolved.outcome === 'escape'
      ? [{ type: 'sceneStarted' as const, title: `After the Combat at ${currentLocation(state).name}` }]
      : []),
  ];
}

export function currentLocation(state: AdventureState): Location {
  return state.world.locations.find((l) => l.id === state.locationId)!;
}

interface Applied {
  state: AdventureState;
  events: AdventureEvent[];
  // Changes the sheet alone would not explain, such as why health was lost.
  changes: string[];
}

function applyToolCalls(state: AdventureState, calls: NarratorToolCall[] = []): Applied {
  const applied = calls.reduce<Applied>(
    (applied, call) => {
      const next = applyToolCall(applied.state, call);
      return {
        state: next.state,
        events: [...applied.events, ...next.events],
        changes: [...applied.changes, ...next.changes],
      };
    },
    { state, events: [], changes: [] },
  );
  const arrived = applied.state.locationId !== state.locationId;
  return arrived ? { ...applied, events: withArrivalScene(applied.state, applied.events) } : applied;
}

// Entering a location opens a Scene even if the Narrator named none.
function withArrivalScene(state: AdventureState, events: AdventureEvent[]): AdventureEvent[] {
  if (events.some((e) => e.type === 'sceneStarted')) return events;
  return [...events, { type: 'sceneStarted', title: currentLocation(state).name }];
}

// The Skill Check itself is applied from the Command, already rolled.
function applyToolCall(state: AdventureState, call: NarratorToolCall): Applied {
  switch (call.tool) {
    case 'start_scene':
      return { state, events: [{ type: 'sceneStarted', title: call.title }], changes: [] };
    case 'move_to': {
      // The game loop sends a bad move back to the Narrator, so reaching here with one is a bug.
      const [error] = travelErrors(state, [call]);
      if (error) throw new Error(error);
      const destination = state.world.locations.find((l) => l.id === call.locationId)!;
      const locations = state.world.locations.map((l) => (l === destination ? { ...l, discovered: true } : l));
      const xp = state.character.xp + (destination.discovered ? 0 : BALANCE.discoveryXp);
      const moved = {
        ...state,
        locationId: destination.id,
        world: { ...state.world, locations },
        character: { ...state.character, xp },
      };
      return {
        state: addToChronicle(moved, `${destination.discovered ? 'Travelled to' : 'Discovered'} ${destination.name}.`),
        events: [],
        changes: destination.discovered ? [] : [`Discovered ${destination.name}`],
      };
    }
    case 'request_skill_check':
      return { state, events: [], changes: [] };
    case 'create_entity':
    case 'transfer_item':
    case 'propose_reward':
      return { ...applyContent(state, call), events: [] };
    case 'shift_relationship':
    case 'record_npc_memory':
    case 'kill_npc':
      return { ...applyNpcCall(state, call), events: [] };
    case 'start_combat':
      return { ...startCombat(state, call), changes: [] };
    case 'update_quest':
      return { ...applyQuestCall(state, call), events: [] };
    case 'add_main_quest_path':
      return { ...applyExtraPath(state, call), events: [] };
    case 'propose_consequence': {
      const note = `A ${call.tier} ${call.kind}: ${call.reason}`;
      const noted = addToChronicle(state, `${note}.`);
      if (call.kind !== 'harm') return { state: noted, events: [], changes: [note] };
      // A consequence wounds but never defeats: Defeat comes from Combat.
      const health = Math.max(1, state.character.health - BALANCE.harm[call.tier]);
      return { state: { ...noted, character: { ...state.character, health } }, events: [], changes: [note] };
    }
  }
}

export function addToChronicle(state: AdventureState, entry: string): AdventureState {
  return { ...state, chronicle: [...state.chronicle, entry] };
}

function chronicleCheck(
  state: AdventureState,
  { degree, attribute, targetId, reason }: RolledSkillCheck,
): AdventureState {
  return addToChronicle(
    state,
    `${/^[AEIOU]/.test(degree) ? 'An' : 'A'} ${degree} on ${attribute} against "${targetId}"${reason ? ` (${reason})` : ''}.`,
  );
}

export function describeChanges(before: Character, after: Character): string[] {
  const numbers: [string, number, number][] = [
    ['Level', before.level, after.level],
    ['Health', before.health, after.health],
    [after.resource, before.resourcePoints, after.resourcePoints],
    ['XP', before.xp, after.xp],
    ['Crowns', before.crowns, after.crowns],
  ];
  return numbers.filter(([, was, now]) => was !== now).map(([label, was, now]) => `${label} ${was} → ${now}`);
}
