import type { z } from 'zod';
import type { GenerationStep } from '../api/schemas.ts';
import type { npcsStepSchema, questStepSchema, worldStepSchema } from './generation.ts';
import type { narratorResponseSchema } from './model.ts';

// The world the scripted Narrator generates, for tests and quota-free local play.
export const drownedBell = {
  world: {
    title: 'The Drowned Bell',
    premise:
      'Beneath the marsh, a chapel bell no one has rung in forty years has begun to toll, and the tide rises with it.',
    startingLocationId: 'ferry',
    locations: [
      {
        id: 'ferry',
        name: 'Saltmarsh Ferry',
        description: 'A rotting landing where the reeds whisper.',
        safe: false,
        connections: ['inn', 'chapel'],
      },
      {
        id: 'inn',
        name: 'The Gull & Lantern',
        description: 'A low, warm inn that smells of peat smoke.',
        safe: true,
        inn: true,
        connections: ['ferry'],
      },
      {
        id: 'chapel',
        name: 'The Drowned Chapel',
        description: 'Half-sunk, its pews float in black water.',
        safe: false,
        connections: ['crypt'],
      },
      {
        id: 'crypt',
        name: "The Tidewarden's Crypt",
        description: 'A flooded stair down into silence.',
        safe: false,
        connections: [],
      },
    ],
  },
  quest: {
    mainQuest: {
      name: 'Silence the Bell',
      description: 'Stop the tolling before the tide swallows Saltmarsh.',
      paths: [
        { id: 'ring', name: 'Ring the bell backwards', description: 'Reverse the old rite at midnight.' },
        { id: 'bargain', name: 'Bargain with the Tidewarden', description: 'Trade it a song for the tide.' },
      ],
    },
    boss: { name: 'The Tidewarden', description: 'A drowned saint who hoards sound.', locationId: 'crypt' },
  },
  npcs: {
    significantNpcs: [
      {
        id: 'mira',
        name: 'Mira Vell',
        description: 'The innkeeper, sleeves rolled, eyes missing nothing.',
        role: 'Innkeeper',
        personality: 'Wry and protective',
        motivations: 'Keep her inn above the waterline.',
        knowledge: 'Who last rang the bell, and why.',
        locationId: 'inn',
        merchant: true,
        allies: ['hesk'],
      },
      {
        id: 'ansel',
        name: 'Brother Ansel',
        description: 'A soaked, shivering monk.',
        role: 'Chapel keeper',
        personality: 'Anxious and devout',
        motivations: 'Atone for abandoning the chapel.',
        knowledge: 'The words of the old rite.',
        locationId: 'chapel',
        allies: [],
      },
      {
        id: 'hesk',
        name: 'Hesk',
        description: 'The ferryman, more beard than face.',
        role: 'Ferryman',
        personality: 'Taciturn',
        motivations: 'Get paid and get home before dark.',
        knowledge: 'Safe channels through the marsh.',
        locationId: 'ferry',
        allies: [],
      },
    ],
  },
  opening: {
    narration:
      'Fog rolls off the marsh as the ferry bumps against the landing. Somewhere beneath the black water, a bell tolls that no one has rung in forty years.',
    suggestedActions: [{ label: 'Ask Hesk about the bell' }, { label: 'Head for the lantern-light of the inn' }],
    toolCalls: [],
  },
} satisfies {
  world: z.input<typeof worldStepSchema>;
  quest: z.input<typeof questStepSchema>;
  npcs: z.input<typeof npcsStepSchema>;
  opening: z.input<typeof narratorResponseSchema>;
} & Record<GenerationStep, unknown>;
