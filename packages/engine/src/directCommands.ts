import type { AdventureState } from './adventure.ts';
import { characterSheet, withRaisedMaximums, type Character } from './character.ts';
import { markChangedDrawers } from './drawers.ts';
import { settleRetryLocks } from './retryLocks.ts';
import { applyTrade, type TradeCommand } from './trade.ts';
import { BALANCE, CONSUMABLE_TYPES, type Attribute, type Item } from './rulebook.ts';

// Applied instantly with no Narrator call, so they never cost the Player an action.
export const ITEM_COMMAND_TYPES = ['equip', 'unequip', 'consume', 'discard'] as const;
type ItemCommand = { type: (typeof ITEM_COMMAND_TYPES)[number]; item: string };
export type DirectCommand = ItemCommand | TradeCommand | { type: 'spendAttributePoint'; attribute: Attribute };

export type DirectCommandResult = { ok: true; state: AdventureState } | { ok: false; error: string };

// Messages are shown to the Player as they are.
export function applyDirectCommand(state: AdventureState, command: DirectCommand): DirectCommandResult {
  const { character } = state;
  if (command.type === 'spendAttributePoint') {
    const changed = spendAttributePoint(character, command.attribute);
    if (typeof changed === 'string') return refuse(changed);
    return {
      ok: true,
      state: markChangedDrawers(state, settleRetryLocks({ ...state, character: changed }), 'character'),
    };
  }
  if (command.type === 'buy' || command.type === 'sell') {
    const traded = applyTrade(state, command);
    if (typeof traded === 'string') return refuse(traded);
    return { ok: true, state: markChangedDrawers(state, settleRetryLocks(traded), 'inventory') };
  }
  const item = character.inventory.find((i) => i.name === command.item);
  if (!item) return refuse(`${character.name} has no ${command.item}.`);
  const changed = changeInventory(character, item, command.type);
  if (typeof changed === 'string') return refuse(changed);
  return {
    ok: true,
    state: markChangedDrawers(state, settleRetryLocks({ ...state, character: changed }), 'inventory'),
  };
}

function spendAttributePoint(character: Character, attribute: Attribute): Character | string {
  const points = character.attributePoints ?? 0;
  if (points < 1) return `${character.name} has no attribute points to spend.`;
  if (character.attributes[attribute] >= BALANCE.attributeCap)
    return `${attribute} is already at its cap of ${BALANCE.attributeCap}.`;
  return withRaisedMaximums(character, {
    ...character,
    attributes: { ...character.attributes, [attribute]: character.attributes[attribute] + 1 },
    attributePoints: points - 1,
  });
}

function changeInventory(character: Character, item: Item, type: ItemCommand['type']): Character | string {
  switch (type) {
    case 'equip':
      if (item.kind === 'consumable') return `${item.name} is not something you can equip.`;
      if (item.equipped) return `${item.name} is already equipped.`;
      return withInventory(
        character,
        character.inventory.map((i) =>
          i === item ? { ...i, equipped: true } : i.kind === item.kind ? unequipped(i) : i,
        ),
      );
    case 'unequip':
      if (item.kind === 'consumable' || !item.equipped) return `${item.name} is not equipped.`;
      return withInventory(
        character,
        character.inventory.map((i) => (i === item ? unequipped(i) : i)),
      );
    case 'consume':
      return consume(character, item);
    case 'discard':
      return withInventory(character, useOne(character.inventory, item));
  }
}

// Shared with Combat, where using a consumable takes the Character's turn.
export function consume(character: Character, item: Item): Character | string {
  if (item.kind !== 'consumable') return `${item.name} cannot be consumed.`;
  const restores = CONSUMABLE_TYPES[item.type];
  const sheet = characterSheet(character);
  const health = Math.min(sheet.maxHealth, sheet.health + restores.health);
  const resourcePoints = Math.min(sheet.maxResourcePoints, sheet.resourcePoints + restores.resource);
  if (health === sheet.health && resourcePoints === sheet.resourcePoints) {
    return `${item.name} would do nothing for ${character.name} now.`;
  }
  return { ...withInventory(character, useOne(character.inventory, item)), health, resourcePoints };
}

const refuse = (error: string): DirectCommandResult => ({ ok: false, error });

const withInventory = (character: Character, inventory: Item[]): Character => ({ ...character, inventory });

export function unequipped(item: Item): Item {
  if (item.kind === 'consumable') return item;
  const { equipped: _, ...rest } = item;
  return rest;
}

export function useOne(inventory: Item[], item: Item): Item[] {
  return inventory.flatMap((i) => (i !== item ? [i] : i.quantity > 1 ? [{ ...i, quantity: i.quantity - 1 }] : []));
}
