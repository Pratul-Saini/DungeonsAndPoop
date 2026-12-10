import { describe, expect, it } from 'vitest';
import { CLASS_NAMES, CLASSES, createCharacter, type CharacterCreation } from './index.ts';

const warrior: CharacterCreation = {
  name: 'Bryn Holloway',
  description: 'Broad-shouldered, with a nose broken twice.',
  background: 'A disgraced caravan guard.',
  class: 'Warrior',
  attributes: { Strength: 8, Dexterity: 5, Constitution: 7, Intelligence: 3, Wisdom: 5, Charisma: 5 },
};

describe('creating a Character', () => {
  it('starts a valid Warrior at level 1 with Stamina and the fixed loadout, including 2 Healing Potions', () => {
    const result = createCharacter(warrior);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.character).toMatchObject({
      name: 'Bryn Holloway',
      class: 'Warrior',
      level: 1,
      resource: 'Stamina',
      attributes: warrior.attributes,
    });
    expect(result.character.inventory).toContainEqual({ name: 'Healing Potion', kind: 'consumable', quantity: 2 });
    expect(result.character.inventory.map((i) => i.name)).toEqual(expect.arrayContaining(['Longsword', 'Chain Armor']));
  });

  it.each([
    ['an attribute above 8', { Strength: 9, Constitution: 6 }],
    ['an attribute below 3', { Intelligence: 2, Charisma: 6 }],
    ['fewer than 15 points spent', { Strength: 7 }],
    ['more than 15 points spent', { Wisdom: 6 }],
    ['a fractional attribute', { Strength: 7.5, Charisma: 5.5 }],
  ])('rejects an allocation with %s', (_, change) => {
    const result = createCharacter({ ...warrior, attributes: { ...warrior.attributes, ...change } });

    expect(result.ok).toBe(false);
  });

  it('rejects a Character with no name', () => {
    expect(createCharacter({ ...warrior, name: '   ' }).ok).toBe(false);
  });

  it.each(CLASS_NAMES)("accepts the %s's one-click recommended spread", (className) => {
    const result = createCharacter({ ...warrior, class: className, attributes: CLASSES[className].recommendedSpread });

    expect(result.ok).toBe(true);
  });
});
