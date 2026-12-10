import {
  ARMOR_TYPES,
  ATTRIBUTES,
  attributeModifier,
  BALANCE,
  CLASSES,
  POINT_BUY,
  RARITY_BONUS,
  rarityOf,
  RESOURCE_ATTRIBUTE,
  UNARMED,
  UNARMORED,
  WEAPON_TYPES,
  type Ability,
  type Attribute,
  type Attributes,
  type ClassName,
  type EquipmentSlot,
  type Item,
  type Resource,
  type StatusEffectName,
} from './rulebook.ts';

export interface CharacterCreation {
  name: string;
  description: string;
  background: string;
  class: ClassName;
  attributes: Attributes;
}

export interface StatusEffect {
  name: StatusEffectName;
  strength: number;
  roundsLeft: number;
}

// Only what play changes is stored; maxima and combat statistics are derived by characterSheet.
export interface Character {
  name: string;
  description: string;
  background: string;
  class: ClassName;
  level: number;
  xp: number;
  // Unspent, from levelling up; absent from Characters saved before levelling existed.
  attributePoints?: number;
  crowns: number;
  attributes: Attributes;
  health: number;
  resource: Resource;
  resourcePoints: number;
  inventory: Item[];
  abilities: Ability[];
  statusEffects: StatusEffect[];
}

export interface CharacterSheet {
  health: number;
  maxHealth: number;
  resourcePoints: number;
  maxResourcePoints: number;
  modifiers: Record<Attribute, number>;
  xp: number;
  // Undefined at the level cap.
  xpToNextLevel: number | undefined;
  attackDamage: number;
  physicalDefense: number;
  magicalDefense: number;
  initiative: number;
  equipped: Partial<Record<EquipmentSlot, string>>;
}

export type CreateCharacterResult = { ok: true; character: Character } | { ok: false; errors: string[] };

export function createCharacter(creation: CharacterCreation): CreateCharacterResult {
  const errors = validateCreation(creation);
  if (errors.length) return { ok: false, errors };
  const rules = CLASSES[creation.class];
  const character: Character = {
    name: creation.name.trim(),
    description: creation.description.trim(),
    background: creation.background.trim(),
    class: creation.class,
    level: 1,
    xp: 0,
    attributePoints: 0,
    crowns: BALANCE.startingCrowns,
    attributes: { ...creation.attributes },
    health: 0,
    resource: rules.resource,
    resourcePoints: 0,
    inventory: rules.loadout.map((item) => ({ ...item })),
    abilities: abilitiesLearnedAt(creation.class, 1),
    statusEffects: [],
  };
  return {
    ok: true,
    character: { ...character, health: maxHealth(character), resourcePoints: maxResourcePoints(character) },
  };
}

export function characterSheet(character: Character): CharacterSheet {
  const { attributes } = character;
  const weaponItem = equippedIn(character, 'weapon');
  const armorItem = equippedIn(character, 'armor');
  const weapon = weaponItem?.kind === 'weapon' ? WEAPON_TYPES[weaponItem.type] : UNARMED;
  const armor = armorItem?.kind === 'armor' ? ARMOR_TYPES[armorItem.type] : UNARMORED;
  const weaponBonus = weaponItem?.kind === 'weapon' ? RARITY_BONUS[rarityOf(weaponItem)] : 0;
  const armorBonus = armorItem?.kind === 'armor' ? RARITY_BONUS[rarityOf(armorItem)] : 0;
  return {
    health: character.health,
    maxHealth: maxHealth(character),
    resourcePoints: character.resourcePoints,
    maxResourcePoints: maxResourcePoints(character),
    modifiers: Object.fromEntries(ATTRIBUTES.map((a) => [a, attributeModifier(attributes[a])])) as Record<
      Attribute,
      number
    >,
    xp: character.xp,
    xpToNextLevel: BALANCE.xpCurve[character.level],
    attackDamage: scaled(weapon.baseDamage + weaponBonus, attributeModifier(attributes[weapon.scaling])),
    physicalDefense: Math.max(0, armor.physicalDefense + armorBonus + attributeModifier(attributes.Constitution)),
    magicalDefense: Math.max(0, armor.magicalDefense + armorBonus + attributeModifier(attributes.Wisdom)),
    initiative: attributeModifier(attributes.Dexterity) + weapon.initiative + armor.initiative,
    equipped: {
      ...(weaponItem && { weapon: weaponItem.name }),
      ...(armorItem && { armor: armorItem.name }),
    },
  };
}

// base × scaling, in whole percent so equal inputs never round differently.
function scaled(base: number, modifier: number): number {
  const percent = 100 + Math.round(BALANCE.combat.scalingPerModifier * 100) * modifier;
  return Math.max(BALANCE.combat.minDamage, Math.floor((base * percent) / 100));
}

export function abilitiesLearnedAt(className: ClassName, level: number): Ability[] {
  return CLASSES[className].abilities
    .filter((a) => a.level === level)
    .map(({ name, description, cost }) => ({ name, description, cost }));
}

// A higher maximum is felt at once, so growing never leaves the Character worse off than before.
export function withRaisedMaximums(before: Character, raised: Character): Character {
  return {
    ...raised,
    health: before.health + maxHealth(raised) - maxHealth(before),
    resourcePoints: before.resourcePoints + maxResourcePoints(raised) - maxResourcePoints(before),
  };
}

export function maxHealth({ attributes, level }: Character): number {
  const { base, perConstitution, perLevel } = BALANCE.health;
  return base + perConstitution * attributes.Constitution + perLevel * (level - 1);
}

export function maxResourcePoints({ attributes, level, resource }: Character): number {
  const { base, perLevel } = BALANCE.resource;
  return base + attributes[RESOURCE_ATTRIBUTE[resource]] + perLevel * (level - 1);
}

export function equippedIn(character: Character, slot: EquipmentSlot): Item | undefined {
  return character.inventory.find((item) => item.kind === slot && item.equipped);
}

export function pointsSpent(attributes: Attributes): number {
  return ATTRIBUTES.reduce((sum, a) => sum + attributes[a] - POINT_BUY.start, 0);
}

function validateCreation({ name, class: className, attributes }: CharacterCreation): string[] {
  const errors: string[] = [];
  if (!name.trim()) errors.push('Your Character needs a name.');
  if (!Object.hasOwn(CLASSES, className)) errors.push(`${className} is not a class in the Rulebook.`);
  for (const attribute of ATTRIBUTES) {
    const value = attributes[attribute];
    if (!Number.isInteger(value) || value < POINT_BUY.start || value > POINT_BUY.max) {
      errors.push(`${attribute} must be a whole number from ${POINT_BUY.start} to ${POINT_BUY.max}.`);
    }
  }
  const spent = pointsSpent(attributes);
  if (spent !== POINT_BUY.points) errors.push(`Spend exactly ${POINT_BUY.points} points (you spent ${spent}).`);
  return errors;
}
