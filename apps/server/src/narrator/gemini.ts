import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import type { GenerationStep } from '../api/schemas.ts';
import { STEP_DEFINITIONS } from './generation.ts';
import {
  epilogueSchema,
  narratorResponseSchema,
  type GenerationRequest,
  type NarratorModel,
  type NarratorRequest,
  type NarratorStream,
} from './model.ts';
import { NarrationStream } from './narrationStream.ts';
import { buildGenerationPrompt, buildPrompt } from './prompt.ts';

const toJsonSchema = (schema: z.ZodType) => {
  const { $schema: _, ...jsonSchema } = z.toJSONSchema(schema, { io: 'input' });
  return jsonSchema;
};
const responseJsonSchema = toJsonSchema(narratorResponseSchema);
const epilogueJsonSchema = toJsonSchema(epilogueSchema);
const generationJsonSchemas = Object.fromEntries(
  Object.entries(STEP_DEFINITIONS).map(([step, { schema }]) => [step, toJsonSchema(schema)]),
) as Record<GenerationStep, object>;

export class GeminiNarrator implements NarratorModel {
  private readonly client: GoogleGenAI;

  constructor(
    apiKey: string,
    private readonly model: string,
  ) {
    this.client = new GoogleGenAI({ apiKey });
  }

  async respond(request: NarratorRequest, stream: NarratorStream): Promise<unknown> {
    const { system, user } = buildPrompt(request);
    const chunks = await this.client.models.generateContentStream({
      model: this.model,
      contents: user,
      config: {
        systemInstruction: system,
        responseMimeType: 'application/json',
        responseJsonSchema: request.ending ? epilogueJsonSchema : responseJsonSchema,
      },
    });

    const narration = new NarrationStream();
    for await (const chunk of chunks) {
      const delta = narration.push(chunk.text ?? '');
      if (delta) stream.narrationDelta(delta);
    }
    return parseOrRaw(narration.raw);
  }

  async generate(request: GenerationRequest): Promise<unknown> {
    const { system, user } = buildGenerationPrompt(request);
    const response = await this.client.models.generateContent({
      model: this.model,
      contents: user,
      config: {
        systemInstruction: system,
        responseMimeType: 'application/json',
        responseJsonSchema: generationJsonSchemas[request.step],
      },
    });
    return parseOrRaw(response.text ?? '');
  }
}

// Unparseable output is still returned, so the game loop's validation can report it back to the model.
function parseOrRaw(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
