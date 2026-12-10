import { PassThrough } from 'node:stream';
import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AdventureState, PlayerAction } from '@dap/engine';
import {
  adventureParamsSchema,
  adventureSummarySchema,
  adventureViewSchema,
  characterCreationRequestSchema,
  playerActionRequestSchema,
  type PlayerActionEvent,
  type PlayerActionRequest,
} from './api/schemas.ts';
import { ACTION_NOT_USED_UP, startAdventure, takePlayerAction, toSummary, toView } from './gameLoop.ts';
import type { NarratorModel } from './narrator/model.ts';
import type { AdventureStore } from './store.ts';

export interface AppOptions {
  narrator: NarratorModel;
  store: AdventureStore;
  logger?: boolean;
}

const messageSchema = z.object({ message: z.string() });
const rejectedSchema = messageSchema.extend({ errors: z.array(z.string()) });

export function buildApp({ narrator, store, logger = false }: AppOptions) {
  const app = Fastify({ logger }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const actionsInFlight = new Set<string>();

  app.get('/api/adventures', { schema: { response: { 200: z.array(adventureSummarySchema) } } }, async () =>
    store.list().map(toSummary),
  );

  app.post(
    '/api/adventures',
    { schema: { body: characterCreationRequestSchema, response: { 201: adventureViewSchema, 400: rejectedSchema } } },
    async (req, reply) => {
      const result = startAdventure(req.body, store);
      if (!result.ok) return reply.code(400).send({ message: 'That Character cannot be created', errors: result.errors });
      return reply.code(201).send(result.adventure);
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
      const playerAction = toPlayerAction(req.body, adventure.state);
      if (!playerAction) return reply.code(409).send({ message: 'That choice is no longer on offer' });
      actionsInFlight.add(id);

      const stream = new PassThrough();
      const emit = (event: PlayerActionEvent) =>
        stream.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);

      takePlayerAction(adventure, playerAction, narrator, store, emit)
        .catch((err: unknown) => {
          req.log.error(err, 'Player Action failed');
          emit({ type: 'error', message: ACTION_NOT_USED_UP, actionConsumed: false });
        })
        .finally(() => {
          actionsInFlight.delete(id);
          stream.end();
        });

      return reply.header('content-type', 'text/event-stream').header('cache-control', 'no-cache').send(stream);
    },
  );

  return app;
}

function toPlayerAction(request: PlayerActionRequest, state: AdventureState): PlayerAction | undefined {
  if (request.kind === 'custom') return { text: request.text, source: 'custom' };
  const suggestion = state.suggestedActions[request.index];
  return suggestion && { text: suggestion.label, source: 'suggested' };
}
