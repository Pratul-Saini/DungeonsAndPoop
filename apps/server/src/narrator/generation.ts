import { npcErrors, questErrors, worldErrors, type AdventureSkeleton } from '@dap/engine';
import { z } from 'zod';
import type { GenerationStep } from '../api/schemas.ts';
import { narratorResponseSchema } from './model.ts';

// Shape and size bounds only; the engine owns the Skeleton's rules. No field takes a number (ADR-0002).
const id = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'use a short lowercase-kebab-case id')
  .max(40)
  .describe('Short lowercase-kebab-case id, used to refer to this from elsewhere.');
const text = (max: number) => z.string().trim().min(1).max(max);

export const worldStepSchema = z.object({
  title: text(80).describe('The Adventure title.'),
  premise: text(800).describe('The situation the Adventure begins in, with a hook tied to the Character.'),
  startingLocationId: id.describe('Id of the location where the Character begins.'),
  locations: z
    .array(
      z.object({
        id,
        name: text(60),
        description: text(400),
        safe: z.boolean().describe('True where the Character may rest, such as an inn or shrine.'),
        inn: z.boolean().optional().describe('True for an inn, which charges for lodging; an inn is also safe.'),
        connections: z.array(id).max(6).describe('Ids of the locations reachable directly from here.'),
      }),
    )
    .min(3)
    .max(8),
});

export const questStepSchema = z.object({
  mainQuest: z.object({
    name: text(80),
    description: text(600),
    paths: z
      .array(z.object({ id, name: text(80), description: text(400) }))
      .max(4)
      .describe('2–4 distinct ways to complete the main quest, suited to different approaches.'),
  }),
  boss: z.object({
    name: text(80),
    description: text(400),
    locationId: id.describe('Id of the location where the boss is found.'),
  }),
});

export const npcsStepSchema = z.object({
  significantNpcs: z
    .array(
      z.object({
        id,
        name: text(60),
        description: text(400),
        role: text(80),
        personality: text(200),
        motivations: text(300),
        knowledge: text(400).describe('What they know that matters to the main quest or the Character.'),
        locationId: id.describe('Id of the location where they are found.'),
        merchant: z.boolean().optional().describe('True if they sell wares to the Character.'),
        allies: z.array(id).max(5).describe('Ids of the other Significant NPCs who would avenge them; may be empty.'),
      }),
    )
    .max(6),
});

export interface StepDefinition<T> {
  schema: z.ZodType<T>;
  check(value: T, skeleton: Partial<AdventureSkeleton>): string[];
  reveal?(value: T): string;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

type Steps = {
  world: StepDefinition<z.infer<typeof worldStepSchema>>;
  quest: StepDefinition<z.infer<typeof questStepSchema>>;
  npcs: StepDefinition<z.infer<typeof npcsStepSchema>>;
  opening: StepDefinition<z.infer<typeof narratorResponseSchema>>;
};

export const STEP_DEFINITIONS: Steps & Record<GenerationStep, unknown> = {
  world: {
    schema: worldStepSchema,
    check: (world) => worldErrors(world),
    reveal: ({ title, locations }) =>
      `${title}: ${plural(locations.length, 'location')} · ${plural(locations.filter((l) => l.safe).length, 'Safe Location')}`,
  },
  quest: {
    schema: questStepSchema,
    check: (quest, { locations = [] }) => questErrors(quest, locations),
    reveal: ({ mainQuest, boss }) =>
      `${mainQuest.name}: ${plural(mainQuest.paths.length, 'path')} · the boss, ${boss.name}`,
  },
  npcs: {
    schema: npcsStepSchema,
    check: ({ significantNpcs }, { locations = [] }) => npcErrors(significantNpcs, locations),
    reveal: ({ significantNpcs }) => {
      const names = significantNpcs.map((n) => n.name);
      return names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
    },
  },
  opening: {
    schema: narratorResponseSchema,
    check: ({ toolCalls }) =>
      toolCalls.some((c) => c.tool !== 'start_scene')
        ? ['The opening page only opens a Scene: propose no other tool calls.']
        : [],
  },
};
