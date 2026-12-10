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
export const BALANCE = {
  bossLevel: 5,
  situationalModifier: { min: -2, max: 2 },
  // Total XP needed to reach each level, from level 1.
  xpCurve: [0, 100, 250, 450, 700],
  health: { base: 10, perConstitution: 2, perLevel: 4 },
  resource: { base: 4, perLevel: 2 },
  // A consequence's harm, in health lost.
  harm: { minor: 3, moderate: 6, major: 10 },
} as const;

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
export type ItemKind = (typeof ITEM_KINDS)[number];

// Mana draws on learning, Stamina on endurance.
export const RESOURCE_ATTRIBUTE: Record<Resource, Attribute> = { Mana: 'Intelligence', Stamina: 'Constitution' };

export interface WeaponType {
  baseDamage: number;
  scaling: Attribute;
  initiative: number;
}

// Trade-offs rather than straight upgrades: light weapons hit softer but act sooner.
export const WEAPON_TYPES = {
  Sword: { baseDamage: 6, scaling: 'Strength', initiative: 0 },
  Dagger: { baseDamage: 4, scaling: 'Dexterity', initiative: 1 },
  Staff: { baseDamage: 3, scaling: 'Intelligence', initiative: 0 },
} as const satisfies Record<string, WeaponType>;
export type WeaponTypeName = keyof typeof WEAPON_TYPES;
export const UNARMED: WeaponType = { baseDamage: 1, scaling: 'Strength', initiative: 0 };

export interface ArmorType {
  physicalDefense: number;
  magicalDefense: number;
  initiative: number;
}

// Heavier armour protects more at the cost of agility.
export const ARMOR_TYPES = {
  Chain: { physicalDefense: 5, magicalDefense: 0, initiative: -1 },
  Leather: { physicalDefense: 3, magicalDefense: 1, initiative: 0 },
  Robes: { physicalDefense: 1, magicalDefense: 4, initiative: 0 },
} as const satisfies Record<string, ArmorType>;
export type ArmorTypeName = keyof typeof ARMOR_TYPES;
export const UNARMORED: ArmorType = { physicalDefense: 0, magicalDefense: 0, initiative: 0 };

export interface ConsumableType {
  health: number;
  resource: number;
}

export const CONSUMABLE_TYPES = {
  'Healing Potion': { health: 10, resource: 0 },
  'Restorative Tonic': { health: 0, resource: 6 },
  Elixir: { health: 6, resource: 4 },
} as const satisfies Record<string, ConsumableType>;
export type ConsumableTypeName = keyof typeof CONSUMABLE_TYPES;

// The name is the item's own; the type is the Rulebook entry its numbers come from.
export type Item =
  | { name: string; kind: 'weapon'; type: WeaponTypeName; quantity: number; equipped?: boolean }
  | { name: string; kind: 'armor'; type: ArmorTypeName; quantity: number; equipped?: boolean }
  | { name: string; kind: 'consumable'; type: ConsumableTypeName; quantity: number };
export type EquipmentSlot = 'weapon' | 'armor';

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

const healingPotions: Item = { name: 'Healing Potion', kind: 'consumable', type: 'Healing Potion', quantity: 2 };

export const CLASSES: Record<ClassName, CharacterClass> = {
  Warrior: {
    resource: 'Stamina',
    playstyle: 'Durable melee combat',
    loadout: [
      { name: 'Longsword', kind: 'weapon', type: 'Sword', quantity: 1, equipped: true },
      { name: 'Chain Armor', kind: 'armor', type: 'Chain', quantity: 1, equipped: true },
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
      { name: 'Dagger', kind: 'weapon', type: 'Dagger', quantity: 1, equipped: true },
      { name: 'Leather Armor', kind: 'armor', type: 'Leather', quantity: 1, equipped: true },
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
      { name: 'Staff', kind: 'weapon', type: 'Staff', quantity: 1, equipped: true },
      { name: 'Robes', kind: 'armor', type: 'Robes', quantity: 1, equipped: true },
      healingPotions,
    ],
    recommendedSpread: { Strength: 3, Dexterity: 5, Constitution: 5, Intelligence: 8, Wisdom: 7, Charisma: 5 },
    abilities: [
      { name: 'Fireball', description: 'Fire that damages every Enemy.', cost: 4 },
      { name: 'Ice Bolt', description: 'Damages one Enemy and slows it.', cost: 3 },
    ],
  },
};
