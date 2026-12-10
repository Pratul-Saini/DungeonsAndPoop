import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { narratorResponseSchema, type NarratorModel, type NarratorRequest, type NarratorStream } from './model.ts';
import { NarrationStream } from './narrationStream.ts';
import { buildPrompt } from './prompt.ts';

const { $schema: _, ...responseJsonSchema } = z.toJSONSchema(narratorResponseSchema, { io: 'input' });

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
      config: { systemInstruction: system, responseMimeType: 'application/json', responseJsonSchema },
    });

    const narration = new NarrationStream();
    for await (const chunk of chunks) {
      const delta = narration.push(chunk.text ?? '');
      if (delta) stream.narrationDelta(delta);
    }
    // Unparseable output is still returned, so the game loop's validation can report it back to the model.
    try {
      return JSON.parse(narration.raw);
    } catch {
      return narration.raw;
    }
  }
}
