import { PassThrough } from 'node:stream';
import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  adventureParamsSchema,
  adventureViewSchema,
  playerActionRequestSchema,
  type PlayerActionEvent,
} from './api/schemas.ts';
import { takePlayerAction, toView } from './gameLoop.ts';
import type { NarratorModel } from './narrator/model.ts';
import { AdventureStore } from './store.ts';

export interface AppOptions {
  narrator: NarratorModel;
  store?: AdventureStore;
  logger?: boolean;
}

const messageSchema = z.object({ message: z.string() });

export function buildApp({ narrator, store = new AdventureStore(), logger = false }: AppOptions) {
  const app = Fastify({ logger }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const actionsInFlight = new Set<string>();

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
      actionsInFlight.add(id);

      const stream = new PassThrough();
      const emit = (event: PlayerActionEvent) =>
        stream.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);

      takePlayerAction(adventure, { text: req.body.text, source: 'custom' }, narrator, store, emit)
        .catch((err: unknown) => {
          req.log.error(err, 'Player Action failed');
          emit({ type: 'error', message: 'The Narrator lost the thread. Your action was not used up.', actionConsumed: false });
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
