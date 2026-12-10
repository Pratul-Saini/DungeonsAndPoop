export const ATTRIBUTES = ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma'] as const;
export type Attribute = (typeof ATTRIBUTES)[number];
export type Attributes = Record<Attribute, number>;

export const CLASS_NAMES = ['Warrior', 'Rogue', 'Mage'] as const;
export type ClassName = (typeof CLASS_NAMES)[number];
export const RESOURCES = ['Mana', 'Stamina'] as const;
export type Resource = (typeof RESOURCES)[number];

export const RELATIONSHIPS = ['Hostile', 'Unfriendly', 'Neutral', 'Friendly', 'Trusted'] as const;
export type Relationship = (typeof RELATIONSHIPS)[number];

// Balance numbers tuned in playtesting; the boss matches the level an Adventure is meant to end at.
export const BALANCE = { bossLevel: 5, situationalModifier: { min: -2, max: 2 } } as const;

export const DIFFICULTIES = { Easy: 5, Moderate: 10, Hard: 15 } as const;
export type Difficulty = keyof typeof DIFFICULTIES;

export const DEGREES_OF_SUCCESS = [
  'Exceptional Success',
  'Success',
  'Partial Success',
  'Failure',
  'Severe Failure',
] as const;
export type DegreeOfSuccess = (typeof DEGREES_OF_SUCCESS)[number];

export const CONSEQUENCE_TIERS = ['minor', 'moderate', 'major'] as const;
export type ConsequenceTier = (typeof CONSEQUENCE_TIERS)[number];
export const CONSEQUENCE_KINDS = ['harm', 'loss', 'complication'] as const;
export type ConsequenceKind = (typeof CONSEQUENCE_KINDS)[number];

export const ITEM_KINDS = ['weapon', 'armor', 'consumable'] as const;

export interface Item {
  name: string;
  kind: (typeof ITEM_KINDS)[number];
  quantity: number;
}

export interface Ability {
  name: string;
  description: string;
  cost: number;
}

export interface CharacterClass {
  resource: Resource;
  playstyle: string;
  loadout: Item[];
  recommendedSpread: Attributes;
  abilities: Ability[];
}

export const POINT_BUY = { start: 3, points: 15, max: 8 } as const;

export function attributeModifier(value: number): number {
  return value - 5;
}

const healingPotions: Item = { name: 'Healing Potion', kind: 'consumable', quantity: 2 };

export const CLASSES: Record<ClassName, CharacterClass> = {
  Warrior: {
    resource: 'Stamina',
    playstyle: 'Durable melee combat',
    loadout: [
      { name: 'Longsword', kind: 'weapon', quantity: 1 },
      { name: 'Chain Armor', kind: 'armor', quantity: 1 },
      healingPotions,
    ],
    recommendedSpread: { Strength: 8, Dexterity: 5, Constitution: 7, Intelligence: 3, Wisdom: 5, Charisma: 5 },
    abilities: [
      { name: 'Power Strike', description: 'A heavy blow that deals increased damage.', cost: 3 },
      { name: 'Guard', description: 'Brace to reduce incoming damage for a Round.', cost: 2 },
    ],
  },
  Rogue: {
    resource: 'Stamina',
    playstyle: 'Agile combat, stealth and deception',
    loadout: [
      { name: 'Dagger', kind: 'weapon', quantity: 1 },
      { name: 'Leather Armor', kind: 'armor', quantity: 1 },
      healingPotions,
    ],
    recommendedSpread: { Strength: 4, Dexterity: 8, Constitution: 5, Intelligence: 5, Wisdom: 4, Charisma: 7 },
    abilities: [
      { name: 'Backstab', description: 'Bonus damage against a vulnerable Enemy.', cost: 3 },
      { name: 'Evasion', description: 'Avoid the next attack aimed at you.', cost: 2 },
    ],
  },
  Mage: {
    resource: 'Mana',
    playstyle: 'Magical attacks and utility',
    loadout: [
      { name: 'Staff', kind: 'weapon', quantity: 1 },
      { name: 'Robes', kind: 'armor', quantity: 1 },
      healingPotions,
    ],
    recommendedSpread: { Strength: 3, Dexterity: 5, Constitution: 5, Intelligence: 8, Wisdom: 7, Charisma: 5 },
    abilities: [
      { name: 'Fireball', description: 'Fire that damages every Enemy.', cost: 4 },
      { name: 'Ice Bolt', description: 'Damages one Enemy and slows it.', cost: 3 },
    ],
  },
};
