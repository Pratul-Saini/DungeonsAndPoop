import {
  ABILITY_TARGETS,
  ARMOR_TYPES,
  ATTRIBUTES,
  CLASS_NAMES,
  COMBAT_OUTCOMES,
  ENDINGS,
  QUEST_STATUSES,
  CONSUMABLE_TYPES,
  DEGREES_OF_SUCCESS,
  DIFFICULTIES,
  DRAWERS,
  ENEMY_BEHAVIOURS,
  ENEMY_STATES,
  ENEMY_TYPES,
  ITEM_COMMAND_TYPES,
  RARITIES,
  PATH_STATUSES,
  RELATIONSHIPS,
  RESOURCES,
  STATUS_EFFECTS,
  WEAPON_TYPES,
} from '@dap/engine';
import { z } from 'zod';

export const attributeSchema = z.enum(ATTRIBUTES);
const classSchema = z.enum(CLASS_NAMES);
// Shape only: the engine owns the point-buy rules.
const attributesSchema = z.object(
  Object.fromEntries(ATTRIBUTES.map((a) => [a, z.number()])) as Record<(typeof ATTRIBUTES)[number], z.ZodNumber>,
);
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
  z.object({ kind: z.literal('action'), text: z.string(), source: z.enum(['suggested', 'custom', 'combat', 'rest']) }),
  z.object({ kind: z.literal('skillCheck'), check: skillCheckSchema }),
  z.object({ kind: z.literal('stateChange'), changes: z.array(z.string()) }),
  z.object({ kind: z.literal('combatStarted'), enemies: z.array(z.string()) }),
  // The ruled ledger of one Combat Round, as the engine resolved it.
  z.object({ kind: z.literal('round'), round: z.int(), events: z.array(z.string()) }),
  z.object({ kind: z.literal('levelUp'), level: z.int(), changes: z.array(z.string()) }),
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

export const typeOf = <T extends object>(types: T) => z.enum(Object.keys(types) as [Extract<keyof T, string>]);
const statusEffectSchema = z.object({ name: typeOf(STATUS_EFFECTS), strength: z.number(), roundsLeft: z.int() });
const itemSchema = z.discriminatedUnion('kind', [
  z.object({
    name: z.string(),
    kind: z.literal('weapon'),
    type: typeOf(WEAPON_TYPES),
    rarity: z.enum(RARITIES).optional(),
    quantity: z.int(),
    equipped: z.boolean().optional(),
  }),
  z.object({
    name: z.string(),
    kind: z.literal('armor'),
    type: typeOf(ARMOR_TYPES),
    rarity: z.enum(RARITIES).optional(),
    quantity: z.int(),
    equipped: z.boolean().optional(),
  }),
  z.object({ name: z.string(), kind: z.literal('consumable'), type: typeOf(CONSUMABLE_TYPES), quantity: z.int() }),
]);
export type ItemView = z.infer<typeof itemSchema>;

export const characterViewSchema = z.object({
  name: z.string(),
  description: z.string(),
  background: z.string(),
  class: classSchema,
  level: z.int(),
  xp: z.int(),
  attributePoints: z.int().optional(),
  crowns: z.int(),
  attributes: attributesSchema,
  health: z.int(),
  resource: z.enum(RESOURCES),
  resourcePoints: z.int(),
  inventory: z.array(itemSchema),
  abilities: z.array(z.object({ name: z.string(), description: z.string(), cost: z.number() })),
  statusEffects: z.array(statusEffectSchema),
});
export type CharacterView = z.infer<typeof characterViewSchema>;

// Derived by the engine, so the UI holds no rules.
export const sheetSchema = z.object({
  health: z.int(),
  maxHealth: z.int(),
  resourcePoints: z.int(),
  maxResourcePoints: z.int(),
  modifiers: attributesSchema,
  xp: z.int(),
  xpToNextLevel: z.int().optional(),
  attackDamage: z.int(),
  physicalDefense: z.int(),
  magicalDefense: z.int(),
  initiative: z.int(),
  equipped: z.object({ weapon: z.string().optional(), armor: z.string().optional() }),
});
export type SheetView = z.infer<typeof sheetSchema>;

export const drawerSchema = z.enum(DRAWERS);
export type DrawerName = z.infer<typeof drawerSchema>;

export const adventureSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  character: characterViewSchema.pick({ name: true, class: true, level: true }),
  location: z.string(),
  lastPlayedAt: z.iso.datetime(),
  ending: z.enum(ENDINGS).optional(),
});
export type AdventureSummary = z.infer<typeof adventureSummarySchema>;

// Discovered locations only: the engine leaves the rest out.
export const mapSchema = z.object({
  currentLocationId: z.string(),
  locations: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string(),
      safe: z.boolean(),
      connections: z.array(z.string()),
    }),
  ),
});
export type MapView = z.infer<typeof mapSchema>;

// Met NPCs only: the engine leaves out anyone the Character has not met.
export const personSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  role: z.string(),
  relationship: z.enum(RELATIONSHIPS),
  memories: z.array(z.string()),
  alive: z.boolean(),
});
export type PersonView = z.infer<typeof personSchema>;

const questSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  main: z.boolean(),
  objectives: z.array(z.object({ text: z.string(), done: z.boolean() })),
  paths: z.array(z.object({ name: z.string(), description: z.string(), status: z.enum(PATH_STATUSES) })).optional(),
});
export const journalSchema = z.object({
  active: z.array(questSchema),
  completed: z.array(questSchema),
  failed: z.array(questSchema),
});
export type JournalView = z.infer<typeof journalSchema>;

const combatOutcomeSchema = z.enum(COMBAT_OUTCOMES);

// Derived by the engine, so the UI holds no rules.
export const combatViewSchema = z.object({
  round: z.int(),
  outcome: combatOutcomeSchema.optional(),
  rewards: z.array(z.string()),
  enemies: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      description: z.string(),
      type: typeOf(ENEMY_TYPES),
      behaviour: z.enum(ENEMY_BEHAVIOURS),
      level: z.int(),
      health: z.int(),
      maxHealth: z.int(),
      attackDamage: z.int(),
      state: z.enum(ENEMY_STATES),
      statusEffects: z.array(statusEffectSchema),
    }),
  ),
  turnOrder: z.array(z.object({ id: z.string(), name: z.string(), initiative: z.int(), isCharacter: z.boolean() })),
  abilities: z.array(
    z.object({
      name: z.string(),
      description: z.string(),
      cost: z.int(),
      target: z.enum(ABILITY_TARGETS),
      affordable: z.boolean(),
    }),
  ),
  consumables: z.array(
    z.object({ name: z.string(), type: typeOf(CONSUMABLE_TYPES), quantity: z.int(), usable: z.boolean() }),
  ),
  fleeDifficulty: difficultySchema,
});
export type CombatView = z.infer<typeof combatViewSchema>;

const priceSchema = z.object({
  base: z.int(),
  charismaPercent: z.int(),
  relationshipPercent: z.int(),
  total: z.int(),
});

// One merchant here, priced by the engine; a Hostile one comes with a refusal and nothing to trade.
export const tradeViewSchema = z.object({
  merchant: z.object({ id: z.string(), name: z.string(), relationship: z.enum(RELATIONSHIPS) }),
  refusal: z.string().optional(),
  wares: z.array(z.object({ item: itemSchema, price: priceSchema })),
  pack: z.array(z.object({ item: itemSchema, price: priceSchema })),
  crowns: z.int(),
});
export type TradeView = z.infer<typeof tradeViewSchema>;

export const adventureViewSchema = z.object({
  id: z.string(),
  title: z.string(),
  location: z.string(),
  map: mapSchema,
  people: z.array(personSchema),
  journal: journalSchema,
  chronicle: z.array(z.string()),
  character: characterViewSchema,
  sheet: sheetSchema,
  changedDrawers: z.array(drawerSchema),
  suggestedActions: z.array(suggestedActionViewSchema),
  combat: combatViewSchema.optional(),
  merchants: z.array(tradeViewSchema),
  // Present where the Character may rest, with what lodging costs.
  rest: z.object({ lodging: z.int() }).optional(),
  ending: z
    .object({
      kind: z.enum(ENDINGS),
      // Absent if the Narrator could not write one.
      epilogue: z.string().optional(),
      summary: z.object({
        path: z.string().optional(),
        level: z.int(),
        notableChoices: z.array(z.string()),
        sideQuests: z.array(z.object({ name: z.string(), status: z.enum(QUEST_STATUSES) })),
      }),
    })
    .optional(),
  log: z.array(logEntrySchema),
});
export type AdventureView = z.infer<typeof adventureViewSchema>;

export const adventureParamsSchema = z.object({ id: z.string() });
export const drawerParamsSchema = adventureParamsSchema.extend({ drawer: drawerSchema });

export const directCommandRequestSchema = z.discriminatedUnion('type', [
  z.object({ type: z.enum(ITEM_COMMAND_TYPES), item: z.string().min(1) }),
  z.object({ type: z.literal('spendAttributePoint'), attribute: attributeSchema }),
  z.object({ type: z.enum(['buy', 'sell']), merchantId: z.string().min(1), item: z.string().min(1) }),
]);
export type DirectCommandRequest = z.infer<typeof directCommandRequestSchema>;

export const playerActionRequestSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('custom'), text: z.string().trim().min(1).max(500) }),
  z.object({ kind: z.literal('suggested'), index: z.int().min(0) }),
  z.object({ kind: z.literal('rest') }),
  z.object({
    kind: z.literal('combat'),
    choice: z.discriminatedUnion('type', [
      z.object({ type: z.literal('attack'), targetId: z.string().min(1) }),
      z.object({ type: z.literal('defend') }),
      z.object({ type: z.literal('ability'), ability: z.string().min(1), targetId: z.string().min(1).optional() }),
      z.object({ type: z.literal('consumable'), item: z.string().min(1) }),
      z.object({ type: z.literal('flee') }),
    ]),
  }),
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
