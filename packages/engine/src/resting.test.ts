import { describe, expect, it } from 'vitest';
import { apply, beginAdventure, characterSheet, restErrors, type AdventureState } from './index.ts';
import { location, skeleton, wren } from './testing.ts';

function adventure(change: Partial<AdventureState['character']> = {}, inn = false): AdventureState {
  const locations = [{ ...location('saltmarsh', ['chapel'], true), inn }, ...skeleton.locations.slice(1)];
  const begun = beginAdventure({ ...wren, ...change }, { ...skeleton, locations });
  if (!begun.ok) throw new Error(begun.errors.join('\n'));
  return begun.state;
}

const rest = (state: AdventureState) =>
  apply(state, { type: 'rest', narration: 'You sleep.', suggestedActions: [{ label: 'Rise' }] });

describe('resting', () => {
  it('restores health and Resource for free outside an inn, and is chronicled', () => {
    const weary = adventure({ health: 3, resourcePoints: 0, crowns: 0 });

    const { state, events } = rest(weary);

    const sheet = characterSheet(state.character);
    expect(sheet.health).toBe(sheet.maxHealth);
    expect(sheet.resourcePoints).toBe(sheet.maxResourcePoints);
    expect(state.character.crowns).toBe(0);
    expect(state.chronicle.at(-1)).toBe('Rested at saltmarsh.');
    expect(events).toContainEqual(expect.objectContaining({ type: 'narrated', text: 'You sleep.' }));
  });

  it('charges for lodging at an inn, and is refused to a Character who cannot pay', () => {
    const rested = rest(adventure({ health: 3, crowns: 7 }, true)).state;
    expect(rested.character.crowns).toBe(2);
    expect(rested.chronicle.at(-1)).toMatch(/5 crowns for lodging/);

    expect(restErrors(adventure({ crowns: 4 }, true))[0]).toMatch(/5 crowns/);
  });

  it('is refused away from a Safe Location and during Combat', () => {
    const unsafe = { ...adventure(), locationId: 'chapel' };
    const fighting = { ...adventure(), combat: { round: 1 } as AdventureState['combat'] };

    expect(restErrors(unsafe)[0]).toMatch(/Safe Location/);
    expect(restErrors(fighting)[0]).toMatch(/Combat/);
    expect(() => rest(unsafe)).toThrow();
  });
});
