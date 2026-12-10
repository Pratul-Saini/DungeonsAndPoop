import { addToChronicle, type AdventureEvent, type AdventureState } from './adventure.ts';
import { abilitiesLearnedAt, maxHealth, maxResourcePoints, withRaisedMaximums, type Character } from './character.ts';
import { BALANCE } from './rulebook.ts';

export const LEVEL_CAP = BALANCE.xpCurve.length;

// Run after anything that can pay XP, so every source levels the Character the same way.
export function settleLevel(state: AdventureState): { state: AdventureState; events: AdventureEvent[] } {
  const events: AdventureEvent[] = [];
  while (state.character.level < LEVEL_CAP && state.character.xp >= BALANCE.xpCurve[state.character.level]!) {
    const before = state.character;
    const learned = abilitiesLearnedAt(before.class, before.level + 1);
    const character: Character = withRaisedMaximums(before, {
      ...before,
      level: before.level + 1,
      attributePoints: (before.attributePoints ?? 0) + BALANCE.attributePointsPerLevel,
      abilities: [...before.abilities, ...learned],
    });
    events.push({
      type: 'levelledUp',
      level: character.level,
      changes: [
        `Max health ${maxHealth(before)} → ${maxHealth(character)}`,
        `Max ${before.resource} ${maxResourcePoints(before)} → ${maxResourcePoints(character)}`,
        `${BALANCE.attributePointsPerLevel} attribute points to spend`,
        ...learned.map((a) => `Learned ${a.name}`),
      ],
    });
    state = addToChronicle({ ...state, character }, `${character.name} reached level ${character.level}.`);
  }
  return { state, events };
}
