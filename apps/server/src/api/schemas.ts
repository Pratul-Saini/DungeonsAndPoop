import { z } from 'zod';

export const attributeSchema = z.enum(['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma']);
export const difficultySchema = z.enum(['Easy', 'Moderate', 'Hard']);

export const suggestedActionSchema = z.object({
  label: z.string().min(1),
  check: z.object({ targetId: z.string().min(1), attribute: attributeSchema, difficulty: difficultySchema }).optional(),
});
export type SuggestedActionView = z.infer<typeof suggestedActionSchema>;

export const logEntrySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('scene'), title: z.string() }),
  z.object({ kind: z.literal('narration'), text: z.string(), refusal: z.boolean().optional() }),
  z.object({ kind: z.literal('action'), text: z.string(), source: z.enum(['suggested', 'custom', 'combat']) }),
]);
export type LogEntry = z.infer<typeof logEntrySchema>;

export const adventureViewSchema = z.object({
  id: z.string(),
  title: z.string(),
  location: z.string(),
  character: z.object({ name: z.string() }),
  suggestedActions: z.array(suggestedActionSchema),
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

export const playerActionEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('narratorStatus'), status: narratorStatusSchema }),
  z.object({ type: z.literal('narrationDelta'), text: z.string() }),
  z.object({ type: z.literal('logEntry'), entry: logEntrySchema }),
  z.object({ type: z.literal('stateApplied'), adventure: adventureViewSchema }),
  z.object({ type: z.literal('error'), message: z.string(), actionConsumed: z.boolean() }),
]);
export type PlayerActionEvent = z.infer<typeof playerActionEventSchema>;
