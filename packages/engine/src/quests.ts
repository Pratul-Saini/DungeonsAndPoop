import { addToChronicle, type AdventureState, type NarratorToolCall } from './adventure.ts';
import { BALANCE, type RewardTier } from './rulebook.ts';
import type { MainQuest } from './skeleton.ts';
import { succeeded, type RolledSkillCheck } from './skillCheck.ts';

export const QUEST_STATUSES = ['Active', 'Completed', 'Failed'] as const;
export type QuestStatus = (typeof QUEST_STATUSES)[number];
export const PATH_STATUSES = ['open', 'blocked', 'taken'] as const;
export type PathStatus = (typeof PATH_STATUSES)[number];

export interface Objective {
  id: string;
  text: string;
  done: boolean;
}

export interface MainQuestPath {
  id: string;
  name: string;
  description: string;
  status: PathStatus;
  // The one path the Narrator may add once every other is blocked.
  extra?: boolean;
}

export interface Quest {
  id: string;
  name: string;
  description: string;
  status: QuestStatus;
  // The Narrator sizes a side quest; the engine turns the tier into its reward (ADR-0002).
  tier: RewardTier;
  objectives: Objective[];
  giverId?: string;
  // Only the main quest has paths; any one of them completes it.
  paths?: MainQuestPath[];
}

export interface SideQuestIdentity {
  kind: 'quest';
  id: string;
  name: string;
  description: string;
  tier: RewardTier;
  objectives: { id: string; text: string }[];
  giverId?: string;
}

export const MAIN_QUEST_ID = 'main-quest';
export const EXTRA_PATH_COSTS = ['skillCheck', 'crowns'] as const;
export type ExtraPathCost = (typeof EXTRA_PATH_COSTS)[number];

export const mainQuestOf = ({ world }: AdventureState): Quest => world.quests.find((q) => q.id === MAIN_QUEST_ID)!;

type QuestCall = Extract<NarratorToolCall, { tool: 'update_quest' }>;
type ExtraPathCall = Extract<NarratorToolCall, { tool: 'add_main_quest_path' }>;

export function mainQuest({ name, description, paths }: MainQuest): Quest {
  return {
    id: MAIN_QUEST_ID,
    name,
    description,
    status: 'Active',
    tier: BALANCE.mainQuestTier,
    objectives: [],
    paths: paths.map((p) => ({ ...p, status: 'open' })),
  };
}

function sideQuest({ kind: _, objectives, ...identity }: SideQuestIdentity): Quest {
  return { ...identity, status: 'Active', objectives: objectives.map((o) => ({ ...o, done: false })) };
}

export interface QuestView {
  id: string;
  name: string;
  description: string;
  main: boolean;
  objectives: { text: string; done: boolean }[];
  paths?: { name: string; description: string; status: PathStatus }[];
}

export interface Journal {
  active: QuestView[];
  completed: QuestView[];
  failed: QuestView[];
}

export function journal({ world }: AdventureState): Journal {
  const view = ({ id, name, description, objectives, paths }: Quest): QuestView => ({
    id,
    name,
    description,
    main: id === MAIN_QUEST_ID,
    objectives: objectives.map(({ text, done }) => ({ text, done })),
    ...(paths && { paths: paths.map(({ name, description, status }) => ({ name, description, status })) }),
  });
  const withStatus = (status: QuestStatus) => world.quests.filter((q) => q.status === status).map(view);
  return { active: withStatus('Active'), completed: withStatus('Completed'), failed: withStatus('Failed') };
}

// Assumes the call passed questCallErrors.
export function applyQuestCall(state: AdventureState, call: QuestCall): { state: AdventureState; changes: string[] } {
  const quest = state.world.quests.find((q) => q.id === call.questId)!;
  const chronicle: string[] = [];
  const changes: string[] = [];
  let { objectives, paths, status } = quest;
  let { character } = state;
  if (call.completeObjective) {
    const objective = objectives.find((o) => o.id === call.completeObjective)!;
    objectives = objectives.map((o) => (o === objective ? { ...o, done: true } : o));
    chronicle.push(`${quest.name}: ${objective.text}, done.`);
    changes.push(`Objective done: ${objective.text}`);
  }
  if (call.addObjective) {
    objectives = [...objectives, { ...call.addObjective, done: false }];
    chronicle.push(`${quest.name}: a new task, ${call.addObjective.text}.`);
    changes.push(`New objective: ${call.addObjective.text}`);
  }
  if (call.blockPath) {
    const path = paths!.find((p) => p.id === call.blockPath)!;
    paths = paths!.map((p) => (p === path ? { ...p, status: 'blocked' as const } : p));
    chronicle.push(`The way to ${quest.name} by ${path.name} is closed: ${call.reason}.`);
    changes.push(`Path blocked: ${path.name}`);
  }
  if (call.status === 'Completed') {
    const { xp, crowns } = BALANCE.questReward[quest.tier];
    character = { ...character, xp: character.xp + xp, crowns: character.crowns + crowns };
    if (call.pathId) paths = paths!.map((p) => (p.id === call.pathId ? { ...p, status: 'taken' as const } : p));
    chronicle.push(`Completed the quest ${quest.name}: ${call.reason}.`);
    changes.push(`Quest completed: ${quest.name}`);
  }
  if (call.status === 'Failed') {
    chronicle.push(`Failed the quest ${quest.name}: ${call.reason}.`);
    changes.push(`Quest failed: ${quest.name}`);
  }
  status = call.status ?? status;
  const updated = updateQuest({ ...state, character }, quest.id, { objectives, status, ...(paths && { paths }) });
  return { state: chronicle.reduce(addToChronicle, updated), changes };
}

// Assumes the call passed questCallErrors.
export function applyExtraPath(
  state: AdventureState,
  { path, cost, reason }: ExtraPathCall,
): { state: AdventureState; changes: string[] } {
  const quest = mainQuestOf(state);
  const paths = [...quest.paths!, { ...path, status: 'open' as const, extra: true }];
  const crowns = state.character.crowns - (cost === 'crowns' ? BALANCE.extraPathCrowns : 0);
  const updated = updateQuest({ ...state, character: { ...state.character, crowns } }, quest.id, { paths });
  return {
    state: addToChronicle(updated, `A new way to ${quest.name} opened, by ${path.name}: ${reason}.`),
    changes: [`New path: ${path.name}`],
  };
}

// Checks one action's calls in order, so a quest or giver created earlier in it counts. Messages are fed back to the Narrator on a retry.
// The check is the action's rolled Skill Check, if any.
export function questCallErrors(
  state: AdventureState,
  toolCalls: NarratorToolCall[],
  check?: RolledSkillCheck,
): string[] {
  const errors: string[] = [];
  const takenNow = new Set<string>();
  const updatedNow = new Set<string>();
  let { locationId } = state;
  const whereabouts = new Map(state.world.npcs.map((n) => [n.id, n.alive ? n.locationId : undefined]));
  let current = state;
  for (const call of toolCalls) {
    if (call.tool === 'move_to') locationId = call.locationId;
    if (call.tool === 'kill_npc') whereabouts.set(call.npcId, undefined);
    if (call.tool === 'create_entity' && call.entity.kind === 'npc') whereabouts.set(call.entity.id, locationId);
    if (call.tool === 'create_entity' && call.entity.kind === 'quest') {
      const { entity } = call;
      errors.push(...takeOnErrors(current, entity, whereabouts.get(entity.giverId ?? '') === locationId));
      takenNow.add(entity.id);
      current = withSideQuest(current, entity);
    }
    if (call.tool === 'add_main_quest_path') {
      const callErrors = extraPathErrors(current, call, check);
      errors.push(...callErrors);
      if (!callErrors.length) current = applyExtraPath(current, call).state;
    }
    if (call.tool !== 'update_quest') continue;
    const callErrors = updatedNow.has(call.questId)
      ? [`Update "${call.questId}" at most once per Player Action: progress comes one step at a time.`]
      : updateErrors(current, call, takenNow);
    updatedNow.add(call.questId);
    errors.push(...callErrors);
    if (!callErrors.length) current = applyQuestCall(current, call).state;
  }
  return errors;
}

export function withSideQuest(state: AdventureState, identity: SideQuestIdentity): AdventureState {
  return { ...state, world: { ...state.world, quests: [...state.world.quests, sideQuest(identity)] } };
}

function takeOnErrors(
  state: AdventureState,
  { giverId, objectives, tier, name }: SideQuestIdentity,
  giverHere: boolean,
): string[] {
  const errors: string[] = [];
  if (giverId && !giverHere)
    errors.push(
      `The quest giver "${giverId}" must be a living Significant NPC here; create them first, or leave giverId out.`,
    );
  if (new Set(objectives.map((o) => o.id)).size !== objectives.length)
    errors.push('Give each objective of a quest its own id.');
  const needed = BALANCE.questObjectivesByTier[tier];
  if (objectives.length < needed)
    errors.push(`A ${tier} quest needs at least ${needed} objectives; make ${name} smaller or give it more to do.`);
  const active = state.world.quests.filter((q) => q.id !== MAIN_QUEST_ID && q.status === 'Active').length;
  if (active >= BALANCE.maxActiveSideQuests)
    errors.push(`The Character already has ${active} side quests in hand; finish one before taking on another.`);
  return errors;
}

function updateErrors(state: AdventureState, call: QuestCall, takenNow: Set<string>): string[] {
  const quest = state.world.quests.find((q) => q.id === call.questId);
  if (!quest) return [`There is no quest "${call.questId}"; take on a side quest with create_entity first.`];
  if (quest.status !== 'Active') return [`${quest.name} is already ${quest.status} and cannot change again.`];
  const { completeObjective, addObjective, status, pathId, blockPath } = call;
  if (!completeObjective && !addObjective && !status && !blockPath) {
    return [
      `update_quest on "${quest.id}" changes nothing: complete or add an objective, block a path, or set a status.`,
    ];
  }
  const errors: string[] = [];
  if (completeObjective) {
    const objective = quest.objectives.find((o) => o.id === completeObjective);
    if (!objective) errors.push(`${quest.name} has no objective "${completeObjective}".`);
    else if (objective.done) errors.push(`${quest.name}'s objective "${completeObjective}" is already done.`);
  }
  if (addObjective && quest.objectives.some((o) => o.id === addObjective.id)) {
    errors.push(`${quest.name} already has an objective "${addObjective.id}"; give the new one its own id.`);
  }
  const { paths } = quest;
  if (!paths && (pathId || blockPath)) errors.push(`Only the main quest ("${MAIN_QUEST_ID}") has paths.`);
  if (paths && blockPath) {
    const path = paths.find((p) => p.id === blockPath);
    if (!path) errors.push(`The main quest has no path "${blockPath}".`);
    else if (path.status === 'blocked') errors.push(`The path "${blockPath}" is already blocked.`);
  }
  if ((status || completeObjective) && takenNow.has(quest.id)) {
    errors.push(`${quest.name} was only taken on in this same action; no progress can be made on it yet.`);
  }
  if (status === 'Completed') {
    const left = quest.objectives.filter((o) => !o.done && o.id !== completeObjective);
    if (left.length)
      errors.push(`${quest.name} still has objectives to do: ${left.map((o) => `"${o.id}"`).join(', ')}.`);
  }
  if (pathId && status !== 'Completed') errors.push('Give pathId only when completing the main quest.');
  if (paths && status === 'Failed') {
    errors.push('The main quest does not simply fail: block its paths with blockPath instead.');
  }
  if (paths && status === 'Completed') {
    const path = paths.find((p) => p.id === pathId);
    if (!pathId)
      errors.push(`Say which path completed the main quest, with pathId: one of ${openPaths(quest).join(', ')}.`);
    else if (!path) errors.push(`The main quest has no path "${pathId}".`);
    else if (path.status === 'blocked' || path.id === blockPath)
      errors.push(`The path "${pathId}" is blocked and cannot complete the main quest.`);
  }
  return errors;
}

function extraPathErrors(state: AdventureState, { path, cost }: ExtraPathCall, check?: RolledSkillCheck): string[] {
  const quest = mainQuestOf(state);
  if (quest.paths!.some((p) => p.extra)) return ['The one extra path to the main quest has already been offered.'];
  if (!allPathsBlocked(state)) return ['Add a main-quest path only once every path to it is blocked.'];
  const errors: string[] = [];
  if (quest.paths!.some((p) => p.id === path.id)) errors.push(`The main quest already has a path "${path.id}".`);
  if (cost === 'crowns' && state.character.crowns < BALANCE.extraPathCrowns)
    errors.push(`The new path costs ${BALANCE.extraPathCrowns} crowns, which the Character does not have.`);
  if (cost === 'skillCheck' && !succeeded(check))
    errors.push('A path paid for with a Skill Check is only added when narrating one that succeeded.');
  return errors;
}

// Every way to the main quest is closed, so the Adventure cannot be won without a new one.
export function allPathsBlocked(state: AdventureState): boolean {
  const main = mainQuestOf(state);
  return main.status === 'Active' && main.paths!.every((p) => p.status === 'blocked');
}

const openPaths = (quest: Quest) => quest.paths!.filter((p) => p.status === 'open').map((p) => `"${p.id}"`);

function updateQuest(state: AdventureState, id: string, change: Partial<Quest>): AdventureState {
  const quests = state.world.quests.map((q) => (q.id === id ? { ...q, ...change } : q));
  return { ...state, world: { ...state.world, quests } };
}
