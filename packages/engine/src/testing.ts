import { createCharacter, type AdventureSkeleton, type Dice } from './index.ts';
import { CLASSES } from './rulebook.ts';

// Fixtures shared by the engine's tests.
const created = createCharacter({
  name: 'Wren Ashdown',
  description: '',
  background: '',
  class: 'Rogue',
  attributes: CLASSES.Rogue.recommendedSpread,
});
if (!created.ok) throw new Error(created.errors.join('\n'));
export const wren = created.character;

export const location = (id: string, connections: string[], safe = false) => ({
  id,
  name: id,
  description: `The ${id}.`,
  safe,
  connections,
});

export const skeleton: AdventureSkeleton = {
  title: 'The Drowned Bell',
  premise: 'A bell beneath the marsh has begun to toll.',
  startingLocationId: 'saltmarsh',
  locations: [location('saltmarsh', ['chapel'], true), location('chapel', ['crypt']), location('crypt', [])],
  mainQuest: {
    name: 'Silence the Bell',
    description: 'Stop the tolling before the tide rises.',
    paths: [
      { id: 'ring', name: 'Ring the bell', description: 'Ring it backwards at midnight.' },
      { id: 'bargain', name: 'Bargain with the Tidewarden', description: 'Trade a song for the tide.' },
    ],
  },
  boss: { name: 'The Tidewarden', description: 'A drowned saint who hoards sound.', locationId: 'crypt' },
  significantNpcs: [
    {
      id: 'mira',
      name: 'Mira Vell',
      description: 'Innkeeper.',
      role: 'Innkeeper',
      personality: 'Wry',
      motivations: 'Keep the inn dry.',
      knowledge: 'Who last rang the bell.',
      locationId: 'saltmarsh',
    },
  ],
};

// A dice source that rolls the given values in order.
export function rolls(...values: number[]): Dice {
  const queue = [...values];
  return () => {
    const next = queue.shift();
    if (next === undefined) throw new Error('The test dice ran out of rolls');
    return next;
  };
}
