import { z } from 'zod';
import type { ActionSource, AdventureState, PlayerAction } from '@dap/engine';
import { suggestedActionSchema, type LogEntry } from '../api/schemas.ts';

export interface NarratorRequest {
  adventure: AdventureState;
  recentExchanges: LogEntry[];
  chronicle: string[];
  playerAction: PlayerAction;
  retry?: { previousResponse: unknown; errors: string[] };
}

export interface NarratorStream {
  narrationDelta(text: string): void;
}

// Returns raw output because model output can't be trusted until the game loop validates it.
export interface NarratorModel {
  respond(request: NarratorRequest, stream: NarratorStream): Promise<unknown>;
}

export const toolCallSchema = z.discriminatedUnion('tool', [
  z
    .object({ tool: z.literal('start_scene'), title: z.string().min(1).max(80) })
    .describe('Open a new Scene with a chapter title, when the place or situation changes decisively.'),
]);

// narration comes first so a streaming adapter can emit it before the rest of the JSON arrives.
export const narratorResponseSchema = z.object({
  narration: z.string().min(1).describe('Second-person prose describing what happens. Never states numbers or changes to the sheets.'),
  suggestedActions: z
    .array(suggestedActionSchema)
    .min(2)
    .max(4)
    .describe('2–4 sensible next actions. Give a check only when the action is uncertain.'),
  toolCalls: z.array(toolCallSchema).default([]).describe('Proposed changes for the engine to validate and apply.'),
  classification: z
    .enum(['guaranteed', 'uncertain', 'impossible'])
    .optional()
    .describe('Required when responding to a custom action. impossible means an in-world refusal with no change.'),
});
export type NarratorResponse = z.infer<typeof narratorResponseSchema>;

export function narratorResponseSchemaFor(source: ActionSource) {
  if (source !== 'custom') return narratorResponseSchema;
  return narratorResponseSchema.refine((r) => r.classification !== undefined, {
    path: ['classification'],
    message: 'classification is required when responding to a custom action',
  });
}
