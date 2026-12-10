import { ATTRIBUTES, CLASS_NAMES, DEGREES_OF_SUCCESS, DIFFICULTIES, ITEM_KINDS, RESOURCES } from '@dap/engine';
import { z } from 'zod';

export const attributeSchema = z.enum(ATTRIBUTES);
const classSchema = z.enum(CLASS_NAMES);
// Shape only: the engine owns the point-buy rules.
const attributesSchema = z.object(Object.fromEntries(ATTRIBUTES.map((a) => [a, z.number()])) as Record<
  (typeof ATTRIBUTES)[number],
  z.ZodNumber
>);
export const difficultySchema = z.enum(Object.keys(DIFFICULTIES) as (keyof typeof DIFFICULTIES)[]);

export const suggestedActionSchema = z.object({
  label: z.string().min(1),
  check: z.object({ targetId: z.string().min(1), attribute: attributeSchema, difficulty: difficultySchema }).optional(),
});

// roll, total and degree are absent while the Skill Check is only announced.
export const skillCheckSchema = z.object({
  targetId: z.string(),
  attribute: attributeSchema,
  difficulty: difficultySchema,
  threshold: z.int(),
  attributeModifier: z.int(),
  situationalModifier: z.int(),
  reason: z.string(),
  roll: z.int().optional(),
  total: z.int().optional(),
  degree: z.enum(DEGREES_OF_SUCCESS).optional(),
});
export type SkillCheckView = z.infer<typeof skillCheckSchema>;
// The Narrator cannot lock a suggestion: only the engine adds this.
const suggestedActionViewSchema = suggestedActionSchema.extend({ locked: z.boolean().optional() });
export type SuggestedActionView = z.infer<typeof suggestedActionViewSchema>;

export const logEntrySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('scene'), title: z.string() }),
  z.object({ kind: z.literal('narration'), text: z.string(), refusal: z.boolean().optional() }),
  z.object({ kind: z.literal('action'), text: z.string(), source: z.enum(['suggested', 'custom', 'combat']) }),
  z.object({ kind: z.literal('skillCheck'), check: skillCheckSchema }),
  z.object({ kind: z.literal('stateChange'), changes: z.array(z.string()) }),
]);
export type LogEntry = z.infer<typeof logEntrySchema>;

export const characterCreationRequestSchema = z.object({
  name: z.string().max(60),
  description: z.string().max(1000),
  background: z.string().max(1000),
  class: classSchema,
  attributes: attributesSchema,
});
export type CharacterCreationRequest = z.infer<typeof characterCreationRequestSchema>;

export const characterViewSchema = z.object({
  name: z.string(),
  description: z.string(),
  background: z.string(),
  class: classSchema,
  level: z.int(),
  attributes: attributesSchema,
  resource: z.enum(RESOURCES),
  inventory: z.array(z.object({ name: z.string(), kind: z.enum(ITEM_KINDS), quantity: z.int() })),
  abilities: z.array(z.object({ name: z.string(), description: z.string(), cost: z.number() })),
});

export const adventureSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  character: characterViewSchema.pick({ name: true, class: true, level: true }),
  location: z.string(),
  lastPlayedAt: z.iso.datetime(),
});
export type AdventureSummary = z.infer<typeof adventureSummarySchema>;

export const adventureViewSchema = z.object({
  id: z.string(),
  title: z.string(),
  location: z.string(),
  character: characterViewSchema,
  suggestedActions: z.array(suggestedActionViewSchema),
  log: z.array(logEntrySchema),
});
export type AdventureView = z.infer<typeof adventureViewSchema>;

export const adventureParamsSchema = z.object({ id: z.string() });

export const playerActionRequestSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('custom'), text: z.string().trim().min(1).max(500) }),
  z.object({ kind: z.literal('suggested'), index: z.int().min(0) }),
]);
export type PlayerActionRequest = z.infer<typeof playerActionRequestSchema>;

export const narratorStatusSchema = z.enum(['thinking', 'retrying', 'enteringChanges']);
export type NarratorStatus = z.infer<typeof narratorStatusSchema>;

// In the order they run; each later step builds on the earlier ones.
export const generationStepSchema = z.enum(['world', 'quest', 'npcs', 'opening']);
export type GenerationStep = z.infer<typeof generationStepSchema>;

export const adventureCreationEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('generationStep'),
    step: generationStepSchema,
    status: z.enum(['working', 'retrying', 'done']),
    reveal: z.string().optional(),
  }),
  z.object({ type: z.literal('adventureCreated'), adventure: adventureViewSchema }),
  z.object({ type: z.literal('error'), message: z.string() }),
]);
export type AdventureCreationEvent = z.infer<typeof adventureCreationEventSchema>;

export const playerActionEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('narratorStatus'), status: narratorStatusSchema }),
  z.object({ type: z.literal('narrationDelta'), text: z.string() }),
  z.object({ type: z.literal('skillCheckAnnounced'), check: skillCheckSchema }),
  z.object({ type: z.literal('skillCheckResolved'), check: skillCheckSchema }),
  z.object({ type: z.literal('logEntry'), entry: logEntrySchema }),
  z.object({ type: z.literal('stateApplied'), adventure: adventureViewSchema }),
  z.object({ type: z.literal('error'), message: z.string(), actionConsumed: z.boolean() }),
]);
export type PlayerActionEvent = z.infer<typeof playerActionEventSchema>;
