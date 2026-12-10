import { ATTRIBUTES, CLASSES, POINT_BUY, type Ability, type Attributes, type ClassName, type Item, type Resource } from './rulebook.ts';

export interface CharacterCreation {
  name: string;
  description: string;
  background: string;
  class: ClassName;
  attributes: Attributes;
}

export interface Character {
  name: string;
  description: string;
  background: string;
  class: ClassName;
  level: number;
  attributes: Attributes;
  resource: Resource;
  inventory: Item[];
  abilities: Ability[];
}

export type CreateCharacterResult = { ok: true; character: Character } | { ok: false; errors: string[] };

export function createCharacter(creation: CharacterCreation): CreateCharacterResult {
  const errors = validateCreation(creation);
  if (errors.length) return { ok: false, errors };
  const rules = CLASSES[creation.class];
  return {
    ok: true,
    character: {
      name: creation.name.trim(),
      description: creation.description.trim(),
      background: creation.background.trim(),
      class: creation.class,
      level: 1,
      attributes: { ...creation.attributes },
      resource: rules.resource,
      inventory: rules.loadout.map((item) => ({ ...item })),
      abilities: rules.abilities.map((ability) => ({ ...ability })),
    },
  };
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
