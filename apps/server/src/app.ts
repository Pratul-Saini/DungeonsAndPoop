import Fastify from 'fastify';
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  adventureParamsSchema,
  adventureViewSchema,
  playerActionRequestSchema,
  type AdventureView,
} from './api/schemas.ts';
import { takePlayerAction } from './gameLoop.ts';
import type { NarratorModel } from './narrator/model.ts';
import { AdventureStore, type StoredAdventure } from './store.ts';

export interface AppOptions {
  narrator: NarratorModel;
  store?: AdventureStore;
  logger?: boolean;
}

const notFoundSchema = z.object({ message: z.string() });

export function buildApp({ narrator, store = new AdventureStore(), logger = false }: AppOptions) {
  const app = Fastify({ logger }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.get(
    '/api/adventures/:id',
    { schema: { params: adventureParamsSchema, response: { 200: adventureViewSchema, 404: notFoundSchema } } },
    async (req, reply) => {
      const adventure = store.get(req.params.id);
      if (!adventure) return reply.code(404).send({ message: 'No such Adventure' });
      return toView(adventure);
    },
  );

  app.post(
    '/api/adventures/:id/actions',
    {
      schema: {
        params: adventureParamsSchema,
        body: playerActionRequestSchema,
        response: { 200: adventureViewSchema, 404: notFoundSchema },
      },
    },
    async (req, reply) => {
      const adventure = store.get(req.params.id);
      if (!adventure) return reply.code(404).send({ message: 'No such Adventure' });
      const next = await takePlayerAction(adventure, { text: req.body.text, source: 'custom' }, narrator);
      store.save(next);
      return toView(next);
    },
  );

  return app;
}

function toView({ id, state, log }: StoredAdventure): AdventureView {
  return {
    id,
    title: state.title,
    location: state.location,
    character: state.character,
    suggestedActions: state.suggestedActions,
    log,
  };
}
