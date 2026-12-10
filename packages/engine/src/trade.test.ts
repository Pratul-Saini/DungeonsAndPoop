import { describe, expect, it } from 'vitest';
import {
  apply,
  applyDirectCommand,
  beginAdventure,
  tradeView,
  type AdventureState,
  type DirectCommand,
  type Relationship,
} from './index.ts';
import { skeleton, wren } from './testing.ts';

const merchantSkeleton = {
  ...skeleton,
  significantNpcs: [{ ...skeleton.significantNpcs[0]!, merchant: true }],
};

function adventure(relationship: Relationship = 'Neutral'): AdventureState {
  const begun = beginAdventure(wren, merchantSkeleton);
  if (!begun.ok) throw new Error(begun.errors.join('\n'));
  const npcs = begun.state.world.npcs.map((n) => ({ ...n, relationship }));
  return { ...begun.state, world: { ...begun.state.world, npcs } };
}

function succeed(state: AdventureState, command: DirectCommand): AdventureState {
  const result = applyDirectCommand(state, command);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

const refusal = (state: AdventureState, command: DirectCommand) => {
  const result = applyDirectCommand(state, command);
  return result.ok ? undefined : result.error;
};

const ware = (state: AdventureState, name: string) => tradeView(state, 'mira')!.wares.find((w) => w.item.name === name);

describe('prices', () => {
  // Wren's Charisma 7 is a +2 modifier: 10% off what she buys and 10% more for what she sells.
  it.each([
    ['Neutral', 0, 7],
    ['Friendly', -10, 6],
    ['Unfriendly', 20, 9],
  ] as const)('break a Healing Potion down by Charisma and a %s Relationship', (relationship, percent, total) => {
    expect(ware(adventure(relationship), 'Healing Potion')!.price).toEqual({
      base: 8,
      charismaPercent: -10,
      relationshipPercent: percent,
      total,
    });
  });

  it('pay half the base for what the Character sells, raised by Charisma', () => {
    const dagger = tradeView(adventure(), 'mira')!.pack.find((p) => p.item.name === 'Dagger');
    expect(dagger!.price).toEqual({ base: 6, charismaPercent: 10, relationshipPercent: 0, total: 7 });
  });

  it('never pay more for an item than buying it back costs', () => {
    const charming = {
      ...adventure('Trusted'),
      character: { ...wren, attributes: { ...wren.attributes, Charisma: 10 } },
    };
    const view = tradeView(charming, 'mira')!;
    const buy = view.wares.find((w) => w.item.name === 'Healing Potion')!.price.total;
    const sell = view.pack.find((p) => p.item.name === 'Healing Potion')!.price.total;
    expect([buy, sell]).toEqual([4, 3]);
  });
});

describe('buying', () => {
  it('moves one from stock to the pack for its price, and the stock stays bought down', () => {
    const before = adventure();
    const stocked = ware(before, 'Healing Potion')!.item.quantity;

    const after = succeed(before, { type: 'buy', merchantId: 'mira', item: 'Healing Potion' });

    expect(after.character.crowns).toBe(before.character.crowns - 7);
    expect(after.character.inventory.find((i) => i.name === 'Healing Potion')!.quantity).toBe(3);
    expect(ware(after, 'Healing Potion')!.item.quantity).toBe(stocked - 1);
    expect(after.chronicle.at(-1)).toMatch(/Bought Healing Potion from Mira Vell for 7 crowns/);
  });

  it('is refused without enough crowns or stock, and changes nothing', () => {
    const broke = { ...adventure(), character: { ...wren, crowns: 2 } };
    expect(refusal(broke, { type: 'buy', merchantId: 'mira', item: 'Healing Potion' })).toMatch(/crowns/);
    expect(refusal(adventure(), { type: 'buy', merchantId: 'mira', item: 'Vorpal Blade' })).toMatch(/Vorpal Blade/);
  });
});

describe('selling', () => {
  it('moves the item into the stock, unequipped, for its price', () => {
    const before = adventure();

    const after = succeed(before, { type: 'sell', merchantId: 'mira', item: 'Dagger' });

    expect(after.character.crowns).toBe(before.character.crowns + 7);
    expect(after.character.inventory.map((i) => i.name)).not.toContain('Dagger');
    expect(ware(after, 'Dagger')!.item).toEqual({ name: 'Dagger', kind: 'weapon', type: 'Dagger', quantity: 1 });
  });
});

describe('who will trade', () => {
  it('a Hostile merchant refuses, though the spread can still show the refusal', () => {
    const hostile = adventure('Hostile');
    expect(tradeView(hostile, 'mira')!.refusal).toMatch(/Mira Vell/);
    expect(refusal(hostile, { type: 'sell', merchantId: 'mira', item: 'Dagger' })).toMatch(/Mira Vell/);
  });

  it('no one trades who is elsewhere, dead or no merchant', () => {
    const away = { ...adventure(), locationId: 'chapel' };
    const dead = adventure();
    dead.world.npcs[0] = { ...dead.world.npcs[0]!, alive: false };
    const begun = beginAdventure(wren, skeleton);
    if (!begun.ok) throw new Error();

    for (const state of [away, dead, begun.state]) {
      expect(tradeView(state, 'mira')).toBeUndefined();
      expect(refusal(state, { type: 'buy', merchantId: 'mira', item: 'Healing Potion' })).toBeDefined();
    }
  });

  it('a merchant met during play is stocked when met', () => {
    const begun = beginAdventure(wren, skeleton);
    if (!begun.ok) throw new Error();
    const met = apply(begun.state, {
      type: 'resolvePlayerAction',
      action: { text: 'I look for a pedlar', source: 'custom' },
      narration: 'A pedlar waves.',
      suggestedActions: [{ label: 'Browse' }],
      classification: 'guaranteed',
      toolCalls: [
        {
          tool: 'create_entity',
          entity: {
            kind: 'npc',
            id: 'pedlar',
            name: 'Old Tam',
            description: 'A pedlar.',
            role: 'Pedlar',
            personality: 'Chatty',
            motivations: 'Sell.',
            knowledge: 'Rumours.',
            merchant: true,
          },
        },
      ],
    }).state;

    expect(tradeView(met, 'pedlar')!.wares.length).toBeGreaterThan(0);
  });
});
