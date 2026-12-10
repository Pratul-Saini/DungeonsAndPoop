import { addToChronicle, type AdventureState } from './adventure.ts';
import { mainQuestOf, type QuestStatus } from './quests.ts';

export const ENDINGS = ['Victory', 'Failure', 'Defeat'] as const;
export type Ending = (typeof ENDINGS)[number];

export interface EndingSummary {
  // The main-quest path that won it, on a Victory.
  path?: string;
  level: number;
  notableChoices: string[];
  sideQuests: { name: string; status: QuestStatus }[];
}

// Run after every Command, so any way of finishing the main quest ends the Adventure the same way.
export function settleEnding(state: AdventureState): AdventureState {
  if (state.ending) return state;
  const quest = mainQuestOf(state);
  if (quest.status === 'Completed') return { ...state, ending: 'Victory' };
  const paths = quest.paths!;
  // Failure waits for the one extra path, so a single setback never ends the Adventure.
  if (paths.some((p) => p.extra) && paths.every((p) => p.status === 'blocked')) {
    const quests = state.world.quests.map((q) => (q === quest ? { ...q, status: 'Failed' as const } : q));
    return addToChronicle(
      { ...state, world: { ...state.world, quests }, ending: 'Failure' },
      `Every way to ${quest.name} is closed: the Adventure has failed.`,
    );
  }
  return state;
}

// Drawn from what the engine recorded, so it never depends on the Narrator.
export function endingSummary(state: AdventureState): EndingSummary | undefined {
  if (!state.ending) return undefined;
  const quest = mainQuestOf(state);
  const taken = quest.paths!.find((p) => p.status === 'taken');
  const notableChoices = [
    ...quest.paths!.filter((p) => p.extra).map((p) => `Found a new way: ${p.name}`),
    ...quest.paths!.filter((p) => p.status === 'blocked').map((p) => `Lost the way: ${p.name}`),
    ...state.world.npcs.filter((n) => !n.alive).map((n) => `Killed ${n.name}`),
    ...state.world.npcs.filter((n) => n.alive && n.relationship === 'Trusted').map((n) => `Won the trust of ${n.name}`),
    ...state.world.npcs.filter((n) => n.alive && n.relationship === 'Hostile').map((n) => `Made an enemy of ${n.name}`),
  ];
  return {
    ...(taken && { path: taken.name }),
    level: state.character.level,
    notableChoices,
    sideQuests: state.world.quests.filter((q) => q !== quest).map(({ name, status }) => ({ name, status })),
  };
}
