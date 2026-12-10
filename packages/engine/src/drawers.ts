import type { AdventureState } from './adventure.ts';
import { characterSheet } from './character.ts';
import { peopleMet } from './npcs.ts';
import { discoveredMap } from './travel.ts';
import { journal } from './quests.ts';

export const DRAWERS = ['character', 'inventory', 'journal', 'people', 'map'] as const;
export type Drawer = (typeof DRAWERS)[number];

// What each drawer shows, so a change is noticed only when the Player would see it.
const CONTENTS: Record<Drawer, (state: AdventureState) => unknown> = {
  character: ({ character }) => {
    const { inventory: _, ...rest } = character;
    return [rest, characterSheet(character)];
  },
  inventory: ({ character }) => [character.inventory, character.crowns],
  journal,
  people: peopleMet,
  map: (state) => [discoveredMap(state), state.chronicle],
};

// The drawer a change was made from is in front of the Player, so it needs no marker.
export function markChangedDrawers(before: AdventureState, after: AdventureState, seenIn?: Drawer): AdventureState {
  const changed = DRAWERS.filter(
    (d) => d !== seenIn && JSON.stringify(CONTENTS[d](before)) !== JSON.stringify(CONTENTS[d](after)),
  );
  const changedDrawers = DRAWERS.filter((d) => after.changedDrawers.includes(d) || changed.includes(d));
  return { ...after, changedDrawers };
}

export function openDrawer(state: AdventureState, drawer: Drawer): AdventureState {
  return { ...state, changedDrawers: state.changedDrawers.filter((d) => d !== drawer) };
}
