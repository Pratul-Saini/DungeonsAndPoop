import { addToChronicle, currentLocation, describeChanges, type AdventureState } from './adventure.ts';
import { characterSheet } from './character.ts';
import { inCombat } from './combat.ts';
import { BALANCE } from './rulebook.ts';

// What resting here would cost, or undefined where the Character cannot rest at all.
export function restOffer(state: AdventureState): { lodging: number } | undefined {
  if (state.ending || inCombat(state) || !currentLocation(state).safe) return undefined;
  return { lodging: currentLocation(state).inn ? BALANCE.lodging : 0 };
}

// Messages are shown to the Player as they are.
export function restErrors(state: AdventureState): string[] {
  if (state.ending) return ['This Adventure has ended.'];
  if (inCombat(state)) return ['You cannot rest in the middle of a Combat.'];
  const offer = restOffer(state);
  if (!offer) return ['You can only rest at a Safe Location.'];
  const { crowns } = state.character;
  if (offer.lodging > crowns) return [`Lodging here costs ${offer.lodging} crowns; you have ${crowns}.`];
  return [];
}

export function rest(state: AdventureState): { state: AdventureState; changes: string[] } {
  // The game loop refuses a rest the rules do not allow before calling the Narrator, so reaching here with one is a bug.
  const [error] = restErrors(state);
  if (error) throw new Error(error);
  const { lodging } = restOffer(state)!;
  const sheet = characterSheet(state.character);
  const character = {
    ...state.character,
    health: sheet.maxHealth,
    resourcePoints: sheet.maxResourcePoints,
    crowns: state.character.crowns - lodging,
    statusEffects: [],
  };
  const paid = lodging ? `, paying ${lodging} crowns for lodging` : '';
  const rested = addToChronicle({ ...state, character }, `Rested at ${currentLocation(state).name}${paid}.`);
  return { state: rested, changes: describeChanges(state.character, character) };
}
