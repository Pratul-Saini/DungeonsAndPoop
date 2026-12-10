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
  // Total XP needed to reach each level, from level 1; its length is the level cap.
  xpCurve: [0, 100, 250, 450, 700],
  attributePointsPerLevel: 2,
  // Spent points cannot raise an attribute past this.
  attributeCap: 10,
  // Paid for finding a location the Character had not been to.
  discoveryXp: 15,
  health: { base: 10, perConstitution: 2, perLevel: 4 },
  resource: { base: 4, perLevel: 2 },
  // A consequence's harm, in health lost.
  harm: { minor: 3, moderate: 6, major: 10 },
  startingCrowns: 10,
  trade: {
    consumablePrice: { 'Healing Potion': 8, 'Restorative Tonic': 8, Elixir: 14 },
    equipmentPrice: { Common: 12, Uncommon: 25, Rare: 50, Epic: 100, Legendary: 250 },
    // A merchant pays this share of an item's base price.
    sellShare: 0.5,
    // Per point of Charisma modifier: what the Character buys gets cheaper, what they sell dearer.
    charismaPercent: 5,
    // On buying prices, reversed on selling; a Hostile merchant will not trade at all.
    relationshipPercent: { Unfriendly: 20, Neutral: 0, Friendly: -10, Trusted: -20 },
    // Equipment is stocked at the best rarity loot could have at the Character's level when the merchant is met.
    stock: { 'Healing Potion': 3, 'Restorative Tonic': 2, Elixir: 1 },
  },
  // Paid to rest at an inn; other Safe Locations are free.
  lodging: 5,
  // What overcoming a challenge pays, by Reward Tier.
  reward: { minor: { xp: 25, crowns: 5 }, moderate: { xp: 50, crowns: 15 }, major: { xp: 100, crowns: 30 } },
  // What completing a quest pays, by the tier the Narrator sized it at; the main quest is always major.
  questReward: { minor: { xp: 40, crowns: 10 }, moderate: { xp: 80, crowns: 25 }, major: { xp: 150, crowns: 50 } },
  mainQuestTier: 'major',
  // The price of the one extra main-quest path, when it is bought rather than won by a Skill Check.
  extraPathCrowns: 20,
  // A bigger side quest must be more work, so a reward cannot be invented and claimed at once.
  questObjectivesByTier: { minor: 1, moderate: 2, major: 3 },
  maxActiveSideQuests: 3,
  // The tier a check's Difficulty can justify, so an easy feat cannot be farmed for major rewards.
  rewardCap: { Easy: 'minor', Moderate: 'moderate', Hard: 'major' },
  // Highest rarity found as ordinary loot, by Character level from 1.
  lootRarityByLevel: ['Uncommon', 'Uncommon', 'Rare', 'Rare', 'Epic'],
  containerMaxItems: 3,
  // Enemy level relative to the Character's; only the boss reaches bossLevel.
  enemyTierOffset: { weak: -1, standard: 0, strong: 1 },
  enemyPerLevel: { health: 4, damage: 1 },
  combat: {
    // Each point of attribute modifier adds this share of a weapon's damage.
    scalingPerModifier: 0.2,
    minDamage: 1,
    // Multiplier on damage taken by anyone who defends that Round.
    defend: 0.5,
    // Defensive Enemies guard, and cowardly ones flee, at or below this share of their health.
    retreatAt: 0.5,
    // Paid per level of each defeated Enemy.
    xpPerEnemyLevel: 20,
    crownsPerEnemyLevel: 4,
    // Damage multiplier of a custom Combat action, by its Skill Check's degree; missing degrees deal none.
    customAction: { 'Exceptional Success': 2, Success: 1.5, 'Partial Success': 1 },
  },
} as const;

export const RARITIES = ['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'] as const;
export type Rarity = (typeof RARITIES)[number];
// Added to a weapon's damage or an armour's defences.
export const RARITY_BONUS: Record<Rarity, number> = { Common: 0, Uncommon: 1, Rare: 2, Epic: 3, Legendary: 5 };
// Legendary items are unique to the Adventure's climax, never ordinary loot.
export type LootSource = 'loot' | 'bossDrop' | 'mainQuestReward';

export function allowedRarities(level: number, source: LootSource): Rarity[] {
  if (source !== 'loot') return [...RARITIES];
  const highest = BALANCE.lootRarityByLevel[Math.min(level, BALANCE.lootRarityByLevel.length) - 1]!;
  return RARITIES.slice(0, RARITIES.indexOf(highest) + 1);
}

export const REWARD_TIERS = ['minor', 'moderate', 'major'] as const;
export type RewardTier = (typeof REWARD_TIERS)[number];

export const ENEMY_TIERS = ['weak', 'standard', 'strong'] as const;
export type EnemyTier = (typeof ENEMY_TIERS)[number];
export const ENEMY_BEHAVIOURS = ['aggressive', 'defensive', 'intelligent', 'cowardly', 'support'] as const;
export type EnemyBehaviour = (typeof ENEMY_BEHAVIOURS)[number];

export interface EnemyType {
  behaviour: EnemyBehaviour;
  health: number;
  damage: number;
  physicalDefense: number;
  magicalDefense: number;
  dexterity: number;
  // What a defeated one leaves behind, if anything.
  drop: ConsumableTypeName | null;
  // Put on the Character by each of its hits that lands.
  inflicts: StatusEffectName | null;
}

// Level-1 stat blocks; the Narrator dresses them as anything from wolves to cultists.
export const ENEMY_TYPES = {
  Brute: {
    behaviour: 'aggressive',
    health: 12,
    damage: 6,
    physicalDefense: 1,
    magicalDefense: 0,
    dexterity: 5,
    drop: 'Healing Potion',
    inflicts: null,
  },
  Guardian: {
    behaviour: 'defensive',
    health: 14,
    damage: 5,
    physicalDefense: 3,
    magicalDefense: 1,
    dexterity: 4,
    drop: null,
    inflicts: null,
  },
  Schemer: {
    behaviour: 'intelligent',
    health: 9,
    damage: 5,
    physicalDefense: 1,
    magicalDefense: 2,
    dexterity: 6,
    drop: 'Restorative Tonic',
    inflicts: 'Weakened',
  },
  Skulker: {
    behaviour: 'cowardly',
    health: 8,
    damage: 4,
    physicalDefense: 0,
    magicalDefense: 0,
    dexterity: 7,
    drop: null,
    inflicts: 'Poisoned',
  },
  Mender: {
    behaviour: 'support',
    health: 9,
    damage: 3,
    physicalDefense: 0,
    magicalDefense: 3,
    dexterity: 5,
    drop: 'Elixir',
    inflicts: null,
  },
} as const satisfies Record<string, EnemyType>;
export type EnemyTypeName = keyof typeof ENEMY_TYPES;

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

// The name is the item's own; the type and rarity (Common when absent) are what its numbers come from.
export type Item =
  | { name: string; kind: 'weapon'; type: WeaponTypeName; rarity?: Rarity; quantity: number; equipped?: boolean }
  | { name: string; kind: 'armor'; type: ArmorTypeName; rarity?: Rarity; quantity: number; equipped?: boolean }
  | { name: string; kind: 'consumable'; type: ConsumableTypeName; quantity: number };
export type EquipmentSlot = 'weapon' | 'armor';

export const rarityOf = (item: Item): Rarity => (item.kind === 'consumable' ? 'Common' : (item.rarity ?? 'Common'));

export interface StatusEffectType {
  // Health lost each Round, a multiplier on damage, or initiative lost, as the effect's kind says.
  strength: number;
  // Rounds it lasts, counting the one it began in. Stunned instead ends with the turn it costs.
  rounds: number;
  description: string;
}

export const STATUS_EFFECTS = {
  Poisoned: { strength: 2, rounds: 3, description: 'Loses health at the end of each Round.' },
  Bleeding: { strength: 2, rounds: 2, description: 'Loses health at the end of each Round.' },
  Burning: { strength: 3, rounds: 2, description: 'Loses health at the end of each Round.' },
  Stunned: { strength: 1, rounds: 1, description: 'Loses their next turn.' },
  Weakened: { strength: 0.75, rounds: 2, description: 'Deals reduced damage.' },
  Slowed: { strength: 3, rounds: 3, description: 'Acts later in the turn order.' },
  Protected: { strength: 0.5, rounds: 1, description: 'Takes reduced damage.' },
} as const satisfies Record<string, StatusEffectType>;
export type StatusEffectName = keyof typeof STATUS_EFFECTS;
export const DAMAGE_OVER_TIME: StatusEffectName[] = ['Poisoned', 'Bleeding', 'Burning'];

export const ABILITY_TARGETS = ['enemy', 'allEnemies', 'self'] as const;
export type AbilityTarget = (typeof ABILITY_TARGETS)[number];

export interface Ability {
  name: string;
  description: string;
  cost: number;
}

export interface AbilityRules extends Ability {
  target: AbilityTarget;
  damage?: {
    modifier: number;
    defence: 'physical' | 'magical';
    // Replaces the modifier against an Enemy that is badly hurt or under a status effect.
    vulnerableModifier?: number;
  };
  // Put on each Enemy hit, or on the Character for a self ability, at the Rulebook's strength unless given.
  effect?: { name: StatusEffectName; strength?: number; rounds?: number };
}

export const ABILITIES = {
  'Power Strike': {
    name: 'Power Strike',
    description: 'A heavy blow that deals increased damage and stuns.',
    cost: 3,
    target: 'enemy',
    damage: { modifier: 1.5, defence: 'physical' },
    effect: { name: 'Stunned' },
  },
  Guard: {
    name: 'Guard',
    description: 'Brace to halve incoming damage for this Round and the next.',
    cost: 2,
    target: 'self',
    effect: { name: 'Protected', rounds: 2 },
  },
  Backstab: {
    name: 'Backstab',
    description: 'Bonus damage against a vulnerable Enemy, leaving it bleeding.',
    cost: 3,
    target: 'enemy',
    damage: { modifier: 1.25, defence: 'physical', vulnerableModifier: 2 },
    effect: { name: 'Bleeding' },
  },
  Evasion: {
    name: 'Evasion',
    description: 'Avoid every attack aimed at you this Round.',
    cost: 2,
    target: 'self',
    effect: { name: 'Protected', strength: 0 },
  },
  Fireball: {
    name: 'Fireball',
    description: 'Fire that damages and burns every Enemy.',
    cost: 4,
    target: 'allEnemies',
    damage: { modifier: 1, defence: 'magical' },
    effect: { name: 'Burning' },
  },
  'Ice Bolt': {
    name: 'Ice Bolt',
    description: 'Damages one Enemy and slows it.',
    cost: 3,
    target: 'enemy',
    damage: { modifier: 1.5, defence: 'magical' },
    effect: { name: 'Slowed' },
  },
  Cleave: {
    name: 'Cleave',
    description: 'A sweeping blow that strikes every Enemy.',
    cost: 4,
    target: 'allEnemies',
    damage: { modifier: 1, defence: 'physical' },
  },
  Sunder: {
    name: 'Sunder',
    description: 'A crushing strike that leaves one Enemy weakened.',
    cost: 5,
    target: 'enemy',
    damage: { modifier: 2, defence: 'physical' },
    effect: { name: 'Weakened' },
  },
  'Poisoned Blade': {
    name: 'Poisoned Blade',
    description: 'A quick cut that poisons one Enemy.',
    cost: 3,
    target: 'enemy',
    damage: { modifier: 1, defence: 'physical' },
    effect: { name: 'Poisoned' },
  },
  Assassinate: {
    name: 'Assassinate',
    description: 'A killing strike, deadliest against a vulnerable Enemy, that stuns.',
    cost: 5,
    target: 'enemy',
    damage: { modifier: 1.5, defence: 'physical', vulnerableModifier: 2.5 },
    effect: { name: 'Stunned' },
  },
  'Arcane Ward': {
    name: 'Arcane Ward',
    description: 'A shimmering ward that turns aside most harm for this Round and the next.',
    cost: 3,
    target: 'self',
    effect: { name: 'Protected', strength: 0.25, rounds: 2 },
  },
  Meteor: {
    name: 'Meteor',
    description: 'A falling star that strikes and burns every Enemy.',
    cost: 6,
    target: 'allEnemies',
    damage: { modifier: 1.75, defence: 'magical' },
    effect: { name: 'Burning' },
  },
} as const satisfies Record<string, AbilityRules>;
export type AbilityName = keyof typeof ABILITIES;

// Looked up by name, so a Character saved before the rules changed still plays by the current ones.
export const abilityRules = (name: string): AbilityRules | undefined =>
  Object.hasOwn(ABILITIES, name) ? ABILITIES[name as AbilityName] : undefined;

export interface ClassAbility extends Ability {
  // The level the Character learns it at.
  level: number;
}

const ability = ({ name, description, cost }: AbilityRules, level = 1): ClassAbility => ({
  name,
  description,
  cost,
  level,
});

export interface CharacterClass {
  resource: Resource;
  playstyle: string;
  loadout: Item[];
  recommendedSpread: Attributes;
  abilities: ClassAbility[];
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
      ability(ABILITIES['Power Strike']),
      ability(ABILITIES.Guard),
      ability(ABILITIES.Cleave, 3),
      ability(ABILITIES.Sunder, 5),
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
      ability(ABILITIES.Backstab),
      ability(ABILITIES.Evasion),
      ability(ABILITIES['Poisoned Blade'], 3),
      ability(ABILITIES.Assassinate, 5),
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
      ability(ABILITIES.Fireball),
      ability(ABILITIES['Ice Bolt']),
      ability(ABILITIES['Arcane Ward'], 3),
      ability(ABILITIES.Meteor, 5),
    ],
  },
};
