import { z } from 'zod';
import {
  ARMOR_TYPES,
  CONSEQUENCE_KINDS,
  CONSEQUENCE_TIERS,
  CONSUMABLE_TYPES,
  ENEMY_TIERS,
  EXTRA_PATH_COSTS,
  ENEMY_TYPES,
  RARITIES,
  REWARD_TIERS,
  WEAPON_TYPES,
  type ActionSource,
  type AdventureSkeleton,
  type AdventureState,
  type Character,
  type CombatOutcome,
  type Ending,
  type PlayerAction,
  type RolledSkillCheck,
} from '@dap/engine';
import {
  attributeSchema,
  difficultySchema,
  suggestedActionSchema,
  typeOf,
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
  // Present when describing a Combat Round the engine has already resolved.
  combatRound?: { round: number; results: string[]; outcome?: CombatOutcome };
  // Present on the one call after the Adventure has ended, which writes its epilogue.
  ending?: Ending;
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

const id = z.string().min(1).max(40);

// Strict, so a Narrator that writes a number is told to drop it rather than having it quietly ignored (ADR-0002).
const itemIdentitySchema = z.discriminatedUnion('kind', [
  z.strictObject({
    name: z.string().min(1).max(60),
    kind: z.literal('weapon'),
    type: typeOf(WEAPON_TYPES),
    rarity: z.enum(RARITIES),
  }),
  z.strictObject({
    name: z.string().min(1).max(60),
    kind: z.literal('armor'),
    type: typeOf(ARMOR_TYPES),
    rarity: z.enum(RARITIES),
  }),
  z.strictObject({ name: z.string().min(1).max(60), kind: z.literal('consumable'), type: typeOf(CONSUMABLE_TYPES) }),
]);

const entityIdentitySchema = z.discriminatedUnion('kind', [
  z
    .strictObject({
      kind: z.literal('npc'),
      id,
      name: z.string().min(1).max(60),
      description: z.string().max(300),
      role: z.string().max(60),
      personality: z.string().max(200),
      motivations: z.string().max(200),
      knowledge: z.string().max(300),
      merchant: z.boolean().optional().describe('True if they sell wares to the Character.'),
    })
    .describe('Someone met here for the first time, such as a tavern patron who could give a side quest.'),
  z
    .strictObject({
      kind: z.literal('enemy'),
      id,
      name: z.string().min(1).max(60),
      description: z.string().max(300),
      type: typeOf(ENEMY_TYPES).describe(
        'Brute aggressive, Guardian defensive, Schemer intelligent, Skulker cowardly, Mender support.',
      ),
      tier: z.enum(ENEMY_TIERS).describe('How dangerous it is for the Character: weak, standard or strong.'),
    })
    .describe('A hostile creature or person met here.'),
  z
    .strictObject({
      kind: z.literal('container'),
      id,
      name: z.string().min(1).max(60),
      contents: z.array(itemIdentitySchema).describe('What is inside; may be empty.'),
    })
    .describe('A chest, corpse, cache or the like, created as it is first opened.'),
  z
    .strictObject({
      kind: z.literal('quest'),
      id,
      name: z.string().min(1).max(80),
      description: z.string().max(300),
      giverId: id.optional().describe('Id of the Significant NPC who asked for it.'),
      tier: z.enum(REWARD_TIERS).describe('How big the task is; the engine sets the reward from it.'),
      objectives: z
        .array(z.strictObject({ id, text: z.string().min(1).max(120) }))
        .min(1)
        .max(3),
    })
    .describe('A side quest the Character has just agreed to take on.'),
]);

export const toolCallSchema = z.discriminatedUnion('tool', [
  z
    .object({ tool: z.literal('start_scene'), title: z.string().min(1).max(80) })
    .describe('Open a new Scene with a chapter title, when the place or situation changes decisively.'),
  z
    .object({
      tool: z.literal('move_to'),
      locationId: z.string().min(1).describe('Id of one of the exits of the current location.'),
    })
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
  z
    .object({ tool: z.literal('create_entity'), entity: entityIdentitySchema })
    .describe('Bring something new into the world as it is encountered. Identity only: the engine sets every number.'),
  z
    .object({
      tool: z.literal('transfer_item'),
      item: z.string().min(1).describe('The item’s name.'),
      from: id.describe('"character" or the id of a container here.'),
      to: id.describe('"character" or the id of a container here.'),
    })
    .describe('The Character takes an item from a container here, or leaves one in it.'),
  z
    .object({ tool: z.literal('propose_reward'), tier: z.enum(REWARD_TIERS), reason: z.string().min(1).max(120) })
    .describe(
      'Reward for a challenge overcome by a successful Skill Check in this action; the engine sets the XP and crowns.',
    ),
  z
    .object({
      tool: z.literal('shift_relationship'),
      npcId: id,
      step: z.union([z.literal(1), z.literal(-1)]).describe('1 to warm, -1 to cool.'),
      reason: z.string().min(1).max(120).describe('What they will remember of it, from their point of view.'),
    })
    .describe(
      'Move a Significant NPC one step along Hostile, Unfriendly, Neutral, Friendly, Trusted. Up only when a Skill Check succeeded in this action; down needs only a reason.',
    ),
  z
    .object({ tool: z.literal('record_npc_memory'), npcId: id, text: z.string().min(1).max(160) })
    .describe('Something a Significant NPC will remember about the Character, from their point of view.'),
  z
    .object({ tool: z.literal('kill_npc'), npcId: id, reason: z.string().min(1).max(120) })
    .describe(
      'A Significant NPC here dies, only after a Skill Check against them succeeded in this action. Witnesses and allies will react.',
    ),
  z
    .object({
      tool: z.literal('start_combat'),
      enemyIds: z.array(id).min(1).describe('Ids of Enemies here, created earlier if new.'),
    })
    .describe('Combat breaks out against Enemies here; the engine runs it Round by Round from the Player’s choices.'),
  z
    .object({
      tool: z.literal('update_quest'),
      questId: id,
      reason: z.string().min(1).max(120).describe('What happened, for the Chronicle.'),
      completeObjective: id.optional().describe('Id of an objective the Character has just achieved.'),
      addObjective: z
        .object({ id, text: z.string().min(1).max(120) })
        .optional()
        .describe('A task the quest has just revealed.'),
      status: z
        .enum(['Completed', 'Failed'])
        .optional()
        .describe('Once the quest is done, or can no longer be done. Final.'),
      pathId: id.optional().describe('The main-quest path that completed it.'),
      blockPath: id.optional().describe('A main-quest path that can no longer be taken.'),
    })
    .describe('Progress on an active quest. The engine pays a completed quest’s reward.'),
  z
    .object({
      tool: z.literal('add_main_quest_path'),
      path: z.object({ id, name: z.string().min(1).max(80), description: z.string().min(1).max(200) }),
      cost: z
        .enum(EXTRA_PATH_COSTS)
        .describe('skillCheck when narrating a Skill Check that succeeded in winning it; crowns when it is bought.'),
      reason: z.string().min(1).max(120).describe('How the new way came to light, for the Chronicle.'),
    })
    .describe('Once per Adventure, and only when every main-quest path is blocked: a new way to complete it.'),
]);

// narration comes first so a streaming adapter can emit it before the rest of the JSON arrives.
export const narratorResponseSchema = z.object({
  narration: z
    .string()
    .min(1)
    .describe('Second-person prose describing what happens. Never states numbers or changes to the sheets.'),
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

export const epilogueSchema = z.object({
  narration: z.string().min(1).describe('The epilogue: what became of the Character and the world.'),
});
