import { addToChronicle, type AdventureState, type Npc } from './adventure.ts';
import { addItem } from './content.ts';
import { unequipped, useOne } from './directCommands.ts';
import {
  allowedRarities,
  ARMOR_TYPES,
  attributeModifier,
  BALANCE,
  rarityOf,
  WEAPON_TYPES,
  type ArmorTypeName,
  type ConsumableTypeName,
  type Item,
  type Relationship,
  type WeaponTypeName,
} from './rulebook.ts';

export type TradeCommand = { type: 'buy' | 'sell'; merchantId: string; item: string };

export interface Price {
  base: number;
  charismaPercent: number;
  relationshipPercent: number;
  total: number;
}

export interface TradeView {
  merchant: { id: string; name: string; relationship: Relationship };
  // Set when the merchant will not trade; wares and pack are then empty.
  refusal?: string;
  wares: { item: Item; price: Price }[];
  pack: { item: Item; price: Price }[];
  crowns: number;
}

// Undefined unless a living merchant is here; a Hostile one still shows, refusing.
export function tradeView(state: AdventureState, merchantId: string): TradeView | undefined {
  const merchant = merchantHere(state, merchantId);
  if (!merchant) return undefined;
  const { id, name, relationship } = merchant;
  const view = { merchant: { id, name, relationship }, crowns: state.character.crowns };
  const refusal = hostileRefusal(merchant);
  if (refusal) return { ...view, refusal, wares: [], pack: [] };
  const priced = (side: 'buy' | 'sell') => (item: Item) => ({ item, price: priceOf(state, merchant, item, side) });
  return {
    ...view,
    wares: (merchant.stock ?? []).map(priced('buy')),
    pack: state.character.inventory.map(priced('sell')),
  };
}

export const merchantsHere = (state: AdventureState): TradeView[] =>
  state.world.npcs.flatMap((n) => tradeView(state, n.id) ?? []);

// Messages are shown to the Player as they are.
export function applyTrade(
  state: AdventureState,
  { type, merchantId, item: name }: TradeCommand,
): AdventureState | string {
  const merchant = merchantHere(state, merchantId);
  if (!merchant) return 'There is no one here to trade with.';
  const refusal = hostileRefusal(merchant);
  if (refusal) return refusal;
  const { character } = state;
  const stock = merchant.stock ?? [];
  const buying = type === 'buy';
  const item = (buying ? stock : character.inventory).find((i) => i.name === name);
  if (!item) return `${buying ? merchant.name : character.name} has no ${name}.`;
  const { total } = priceOf(state, merchant, item, type);
  if (buying && total > character.crowns)
    return `${name} costs ${total} crowns; ${character.name} has ${character.crowns}.`;
  const one = { ...unequipped(item), quantity: 1 };
  // Items are found by name, so two different ones may not share it on either side.
  const destination = buying ? character.inventory : stock;
  if (
    destination.some(
      (i) => i.name === name && (i.kind !== 'consumable' || i.kind !== item.kind || i.type !== item.type),
    )
  ) {
    return `${buying ? character.name : merchant.name} already holds a ${name}.`;
  }

  const inventory = buying ? addItem(character.inventory, one) : useOne(character.inventory, item);
  const crowns = character.crowns + (buying ? -total : total);
  const npcs = state.world.npcs.map((n) =>
    n === merchant ? { ...n, stock: buying ? useOne(stock, item) : addItem(stock, one) } : n,
  );
  const traded = { ...state, character: { ...character, inventory, crowns }, world: { ...state.world, npcs } };
  const note = buying ? `Bought ${name} from ${merchant.name}` : `Sold ${name} to ${merchant.name}`;
  return addToChronicle(traded, `${note} for ${total} crowns.`);
}

// Stocked when first met, at the Character's level then, so the wares never shift afterwards.
export function stockMerchant(npc: Npc, level: number): Npc {
  if (!npc.merchant || npc.stock) return npc;
  const rarity = allowedRarities(level, 'loot').at(-1)!;
  const consumables = Object.entries(BALANCE.trade.stock).map(([type, quantity]): Item => ({
    name: type,
    kind: 'consumable',
    type: type as ConsumableTypeName,
    quantity,
  }));
  const weapons = (Object.keys(WEAPON_TYPES) as WeaponTypeName[]).map((type): Item => ({
    name: `${rarity} ${type}`,
    kind: 'weapon',
    type,
    rarity,
    quantity: 1,
  }));
  const armour = (Object.keys(ARMOR_TYPES) as ArmorTypeName[]).map((type): Item => ({
    name: `${rarity} ${type === 'Robes' ? type : `${type} Armor`}`,
    kind: 'armor',
    type,
    rarity,
    quantity: 1,
  }));
  return { ...npc, stock: [...consumables, ...weapons, ...armour] };
}

function priceOf(state: AdventureState, merchant: Npc, item: Item, side: 'buy' | 'sell'): Price {
  const { trade } = BALANCE;
  const full = item.kind === 'consumable' ? trade.consumablePrice[item.type] : trade.equipmentPrice[rarityOf(item)];
  const sign = side === 'buy' ? -1 : 1;
  const base = side === 'buy' ? full : Math.floor(full * trade.sellShare);
  // + 0 turns -0 into 0, which the Player should never see.
  const charismaPercent = sign * attributeModifier(state.character.attributes.Charisma) * trade.charismaPercent + 0;
  const relationshipPercent = -sign * relationshipPercentOf(merchant.relationship) + 0;
  const modified = Math.max(1, Math.round((base * (100 + charismaPercent + relationshipPercent)) / 100));
  // Selling never pays what buying the same item back costs, so crowns cannot be farmed.
  const total =
    side === 'sell' ? Math.max(1, Math.min(modified, priceOf(state, merchant, item, 'buy').total - 1)) : modified;
  return { base, charismaPercent, relationshipPercent, total };
}

function relationshipPercentOf(relationship: Relationship): number {
  const { relationshipPercent } = BALANCE.trade;
  return relationship === 'Hostile' ? 0 : relationshipPercent[relationship];
}

const merchantHere = (state: AdventureState, id: string) =>
  state.world.npcs.find((n) => n.id === id && n.merchant && n.alive && n.locationId === state.locationId);

const hostileRefusal = (merchant: Npc) =>
  merchant.relationship === 'Hostile' ? `${merchant.name} will not trade with you.` : undefined;
