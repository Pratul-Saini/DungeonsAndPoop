import { describe, expect, it } from 'vitest';
import {
  applyDirectCommand,
  beginAdventure,
  characterSheet,
  openDrawer,
  type AdventureState,
  type Character,
  type DirectCommand,
  type Item,
} from './index.ts';
import { skeleton, wren } from './testing.ts';

const longsword: Item = { name: 'Longsword', kind: 'weapon', type: 'Sword', quantity: 1 };

function adventureWith(change: Partial<AdventureState['character']> = {}): AdventureState {
  const begun = beginAdventure({ ...wren, ...change }, skeleton);
  if (!begun.ok) throw new Error(begun.errors.join('\n'));
  return begun.state;
}

function succeed(state: AdventureState, command: Parameters<typeof applyDirectCommand>[1]): AdventureState {
  const result = applyDirectCommand(state, command);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

const sheet = (state: AdventureState) => characterSheet(state.character);

describe('equipping', () => {
  it('swaps out what was in the slot, and the derived statistics follow the new weapon', () => {
    const before = adventureWith({ inventory: [...wren.inventory, longsword] });

    const after = succeed(before, { type: 'equip', item: 'Longsword' });

    // Wren's Dagger scales ×1.6 with Dexterity 8; a Sword scales ×0.8 with her Strength 4 and is slower.
    expect(sheet(before)).toMatchObject({ attackDamage: 6, initiative: 4, equipped: { weapon: 'Dagger' } });
    expect(sheet(after)).toMatchObject({ attackDamage: 4, initiative: 3, equipped: { weapon: 'Longsword' } });
    expect(after.character.inventory.filter((i) => i.kind === 'weapon' && i.equipped)).toHaveLength(1);
  });

  it('leaves the slot empty on unequip, so the Character fights unarmoured', () => {
    const after = succeed(adventureWith(), { type: 'unequip', item: 'Leather Armor' });

    expect(sheet(after)).toMatchObject({ physicalDefense: 0, equipped: { weapon: 'Dagger' } });
    expect(sheet(after).equipped.armor).toBeUndefined();
    expect(after.character.inventory.map((i) => i.name)).toContain('Leather Armor');
  });
});

describe('consuming', () => {
  it('restores health up to the maximum and uses up the item', () => {
    const wounded = adventureWith({ health: 5 });

    const once = succeed(wounded, { type: 'consume', item: 'Healing Potion' });
    const twice = succeed(once, { type: 'consume', item: 'Healing Potion' });

    expect(sheet(once).health).toBe(15);
    expect(sheet(twice).health).toBe(sheet(twice).maxHealth);
    expect(twice.character.inventory.map((i) => i.name)).not.toContain('Healing Potion');
  });
});

describe('discarding', () => {
  it('drops the item for good, taking it out of its slot', () => {
    const after = succeed(adventureWith(), { type: 'discard', item: 'Dagger' });

    expect(after.character.inventory.map((i) => i.name)).not.toContain('Dagger');
    expect(sheet(after).equipped.weapon).toBeUndefined();
  });
});

describe('spending an attribute point', () => {
  it('raises the attribute, and the derived statistics and current health with it', () => {
    const after = succeed(adventureWith({ attributePoints: 2 }), {
      type: 'spendAttributePoint',
      attribute: 'Constitution',
    });

    expect(after.character.attributes.Constitution).toBe(6);
    expect(after.character.attributePoints).toBe(1);
    expect(sheet(after)).toMatchObject({ health: 22, maxHealth: 22, physicalDefense: 4 });
  });
});

describe('a Direct Command the rules do not allow', () => {
  it.each([
    [
      'spending an attribute point the Character does not have',
      { type: 'spendAttributePoint', attribute: 'Dexterity' },
    ],
    [
      'raising an attribute past the cap of 10',
      { type: 'spendAttributePoint', attribute: 'Dexterity' },
      { attributePoints: 1, attributes: { ...wren.attributes, Dexterity: 10 } },
    ],
    ['equipping an item the Character does not have', { type: 'equip', item: 'Longsword' }],
    ['equipping a consumable', { type: 'equip', item: 'Healing Potion' }],
    ['consuming a weapon', { type: 'consume', item: 'Dagger' }],
    ['unequipping what is not equipped', { type: 'unequip', item: 'Healing Potion' }],
    ['drinking a Healing Potion at full health', { type: 'consume', item: 'Healing Potion' }],
  ] as [string, DirectCommand, Partial<Character>?][])('is refused with a reason when %s', (_, command, character) => {
    const before = adventureWith(character);

    const result = applyDirectCommand(before, command);

    expect(result).toEqual({ ok: false, error: expect.any(String) });
  });
});

describe('drawer change markers', () => {
  it("marks the Character drawer when equipping changes the sheet, but not the Inventory it was done from, until it's opened", () => {
    const before = adventureWith({ inventory: [...wren.inventory, longsword] });

    const equipped = succeed(before, { type: 'equip', item: 'Longsword' });
    const opened = openDrawer(equipped, 'character');

    expect(before.changedDrawers).toEqual([]);
    expect(equipped.changedDrawers).toEqual(['character']);
    expect(opened.changedDrawers).toEqual([]);
  });
});
