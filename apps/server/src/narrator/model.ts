import { z } from 'zod';
import {
  CONSEQUENCE_KINDS,
  CONSEQUENCE_TIERS,
  type ActionSource,
  type AdventureSkeleton,
  type AdventureState,
  type Character,
  type PlayerAction,
  type RolledSkillCheck,
} from '@dap/engine';
import {
  attributeSchema,
  difficultySchema,
  suggestedActionSchema,
  type GenerationStep,
  type LogEntry,
} from '../api/schemas.ts';

export interface RejectedResponse {
  previousResponse: unknown;
  errors: string[];
}

export interface NarratorRequest {
  adventure: AdventureState;
  recentExchanges: LogEntry[];
  playerAction: PlayerAction;
  // Present on the second call, once the Skill Check the first call requested has been rolled.
  skillCheck?: RolledSkillCheck;
  retry?: RejectedResponse;
}

// One bounded step of Adventure Skeleton generation, given what the earlier steps produced.
export interface GenerationRequest {
  step: GenerationStep;
  character: Character;
  skeleton: Partial<AdventureSkeleton>;
  retry?: RejectedResponse;
}

export interface NarratorStream {
  narrationDelta(text: string): void;
}

// Returns raw output because model output can't be trusted until the game loop validates it.
export interface NarratorModel {
  respond(request: NarratorRequest, stream: NarratorStream): Promise<unknown>;
  generate(request: GenerationRequest): Promise<unknown>;
}

export const toolCallSchema = z.discriminatedUnion('tool', [
  z
    .object({ tool: z.literal('start_scene'), title: z.string().min(1).max(80) })
    .describe('Open a new Scene with a chapter title, when the place or situation changes decisively.'),
  z
    .object({ tool: z.literal('move_to'), locationId: z.string().min(1).describe('Id of one of the exits of the current location.') })
    .describe('The Character leaves for a connected location. At most one, and never alongside a Skill Check.'),
  z
    .object({
      tool: z.literal('request_skill_check'),
      targetId: z.string().min(1).describe('Id of what the action is aimed at, such as an NPC id or "chapel-door".'),
      attribute: attributeSchema,
      difficulty: difficultySchema,
      situationalModifier: z.int().describe('From -2 to 2; 0 unless the situation clearly helps or hinders.'),
      reason: z.string().max(120).describe('Why the situational modifier applies, or why the check is needed.'),
    })
    .describe('Ask the engine to roll a Skill Check for an uncertain action. At most one, before you know the result.'),
  z
    .object({
      tool: z.literal('propose_consequence'),
      tier: z.enum(CONSEQUENCE_TIERS),
      kind: z.enum(CONSEQUENCE_KINDS),
      reason: z.string().min(1).max(120),
    })
    .describe('The cost of a Skill Check that fell short. Required after a Partial Success or Severe Failure.'),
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
