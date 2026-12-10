import { randomInt } from 'node:crypto';
import { PassThrough } from 'node:stream';
import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  applyDirectCommand,
  combatChoiceErrors,
  createCharacter,
  inCombat,
  openDrawer,
  restErrors,
  type AdventureState,
  type Dice,
  type PlayerAction,
} from '@dap/engine';
import type { FastifyReply } from 'fastify';
import {
  adventureParamsSchema,
  adventureSummarySchema,
  adventureViewSchema,
  characterCreationRequestSchema,
  directCommandRequestSchema,
  drawerParamsSchema,
  playerActionRequestSchema,
  type AdventureCreationEvent,
  type PlayerActionEvent,
  type PlayerActionRequest,
} from './api/schemas.ts';
import {
  ACTION_NOT_USED_UP,
  GENERATION_FAILED,
  generateAdventure,
  takeCombatRound,
  takePlayerAction,
  takeRest,
  toSummary,
  toView,
} from './gameLoop.ts';
import type { NarratorModel } from './narrator/model.ts';
import type { AdventureStore, StoredAdventure } from './store.ts';

export interface AppOptions {
  narrator: NarratorModel;
  store: AdventureStore;
  dice?: Dice;
  logger?: boolean;
}

const d20: Dice = () => randomInt(1, 21);

const messageSchema = z.object({ message: z.string() });
const rejectedSchema = messageSchema.extend({ errors: z.array(z.string()) });

export function buildApp({ narrator, store, dice = d20, logger = false }: AppOptions) {
  const app = Fastify({ logger }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const actionsInFlight = new Set<string>();

  app.get('/api/adventures', { schema: { response: { 200: z.array(adventureSummarySchema) } } }, async () =>
    store.list().map(toSummary),
  );

  // Responds with an SSE stream of AdventureCreationEvents once the Character is valid.
  app.post(
    '/api/adventures',
    {
      schema: {
        body: characterCreationRequestSchema,
        response: { 200: z.instanceof(PassThrough), 400: rejectedSchema },
      },
    },
    async (req, reply) => {
      const created = createCharacter(req.body);
      if (!created.ok) {
        return reply.code(400).send({ message: 'That Character cannot be created', errors: created.errors });
      }
      const { stream, emit } = eventStream<AdventureCreationEvent>();
      generateAdventure(created.character, narrator, store, emit)
        .catch((err: unknown) => {
          req.log.error(err, 'Adventure generation failed');
          emit({ type: 'error', message: GENERATION_FAILED });
        })
        .finally(() => stream.end());
      return sendStream(reply, stream);
    },
  );

  app.get(
    '/api/adventures/:id',
    { schema: { params: adventureParamsSchema, response: { 200: adventureViewSchema, 404: messageSchema } } },
    async (req, reply) => {
      const adventure = store.get(req.params.id);
      if (!adventure) return reply.code(404).send({ message: 'No such Adventure' });
      return toView(adventure);
    },
  );

  // Responds with an SSE stream of PlayerActionEvents.
  app.post(
    '/api/adventures/:id/actions',
    {
      schema: {
        params: adventureParamsSchema,
        body: playerActionRequestSchema,
        response: { 200: z.instanceof(PassThrough), 404: messageSchema, 409: messageSchema },
      },
    },
    async (req, reply) => {
      const { id } = req.params;
      const adventure = store.get(id);
      if (!adventure) return reply.code(404).send({ message: 'No such Adventure' });
      if (actionsInFlight.has(id)) {
        return reply.code(409).send({ message: 'The Narrator is still working on your last action' });
      }
      const refused = refusalOf(req.body, adventure.state);
      if (refused) return reply.code(409).send({ message: refused });
      const take = startAction(req.body, adventure.state, { narrator, store, dice });
      if (!take) return reply.code(409).send({ message: 'That choice is no longer on offer' });
      actionsInFlight.add(id);

      const { stream, emit } = eventStream<PlayerActionEvent>();
      take(adventure, emit)
        .catch((err: unknown) => {
          req.log.error(err, 'Player Action failed');
          emit({ type: 'error', message: ACTION_NOT_USED_UP, actionConsumed: false });
        })
        .finally(() => {
          actionsInFlight.delete(id);
          stream.end();
        });

      return sendStream(reply, stream);
    },
  );

  // A Player Action in flight would overwrite any change made meanwhile with the state it started from.
  const idleAdventure = (id: string, reply: FastifyReply) => {
    const adventure = store.get(id);
    if (!adventure) reply.code(404).send({ message: 'No such Adventure' });
    else if (actionsInFlight.has(id))
      reply.code(409).send({ message: 'Wait for the Narrator to finish your last action' });
    else return adventure;
    return undefined;
  };

  app.post(
    '/api/adventures/:id/commands',
    {
      schema: {
        params: adventureParamsSchema,
        body: directCommandRequestSchema,
        response: { 200: adventureViewSchema, 400: messageSchema, 404: messageSchema, 409: messageSchema },
      },
    },
    async (req, reply) => {
      const { id } = req.params;
      const adventure = idleAdventure(id, reply);
      if (!adventure) return reply;
      if (adventure.state.ending) return reply.code(409).send({ message: ENDED });
      if (inCombat(adventure.state)) return reply.code(409).send({ message: 'Not during a Combat' });
      const result = applyDirectCommand(adventure.state, req.body);
      if (!result.ok) return reply.code(400).send({ message: result.error });
      store.save(id, result.state);
      return toView({ ...adventure, state: result.state });
    },
  );

  app.post(
    '/api/adventures/:id/drawers/:drawer/opened',
    {
      schema: {
        params: drawerParamsSchema,
        response: { 200: adventureViewSchema, 404: messageSchema, 409: messageSchema },
      },
    },
    async (req, reply) => {
      const { id, drawer } = req.params;
      const adventure = idleAdventure(id, reply);
      if (!adventure) return reply;
      const state = openDrawer(adventure.state, drawer);
      store.save(id, state);
      return toView({ ...adventure, state });
    },
  );

  return app;
}

function eventStream<E extends { type: string }>() {
  const stream = new PassThrough();
  const emit = (event: E) => stream.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
  return { stream, emit };
}

const sendStream = (reply: FastifyReply, stream: PassThrough) =>
  reply.header('content-type', 'text/event-stream').header('cache-control', 'no-cache').send(stream);

const ENDED = 'This Adventure has ended';

type Take = (adventure: StoredAdventure, emit: (event: PlayerActionEvent) => void) => Promise<void>;

// Undefined when the request names a suggestion no longer on offer.
function startAction(
  request: PlayerActionRequest,
  state: AdventureState,
  deps: Required<Pick<AppOptions, 'narrator' | 'store' | 'dice'>>,
): Take | undefined {
  if (request.kind === 'combat') return (adventure, emit) => takeCombatRound(adventure, request.choice, deps, emit);
  if (request.kind === 'rest') return (adventure, emit) => takeRest(adventure, deps, emit);
  const playerAction = toPlayerAction(request, state);
  return playerAction && ((adventure, emit) => takePlayerAction(adventure, playerAction, deps, emit));
}

// Combat holds the Player to its menu until it ends.
function refusalOf(request: PlayerActionRequest, state: AdventureState): string | undefined {
  if (state.ending) return ENDED;
  if (request.kind === 'combat') return combatChoiceErrors(state, request.choice)[0];
  if (request.kind === 'rest') return restErrors(state)[0];
  // A custom action is the one way off the menu, and it takes the Character's turn.
  if (inCombat(state) && request.kind !== 'custom')
    return 'You are in the middle of a Combat: choose from its menu, or try something of your own';
  return undefined;
}

function toPlayerAction(
  request: Exclude<PlayerActionRequest, { kind: 'combat' | 'rest' }>,
  state: AdventureState,
): PlayerAction | undefined {
  if (request.kind === 'custom') return { text: request.text, source: 'custom' };
  const suggestion = state.suggestedActions[request.index];
  if (!suggestion || suggestion.locked) return undefined;
  return { text: suggestion.label, source: 'suggested', ...(suggestion.check && { check: suggestion.check }) };
}
