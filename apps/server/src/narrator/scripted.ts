import type { GenerationRequest, NarratorModel, NarratorRequest, NarratorStream } from './model.ts';
import { drownedBell } from './scriptedWorld.ts';

type Script = unknown[] | ((request: NarratorRequest) => unknown | Promise<unknown>);
type GenerationScript = (request: GenerationRequest) => unknown | Promise<unknown>;

// Fake Narrator so tests and local dev never spend LLM quota.
export class ScriptedNarrator implements NarratorModel {
  readonly requests: NarratorRequest[] = [];
  readonly generationRequests: GenerationRequest[] = [];
  private readonly script: Script;
  private readonly generation: GenerationScript;
  private readonly wordDelayMs: number;

  // wordDelayMs paces the stream like a real model in dev play; tests leave it at 0.
  constructor(
    script: Script,
    {
      wordDelayMs = 0,
      generation = ({ step }) => drownedBell[step],
    }: { wordDelayMs?: number; generation?: GenerationScript } = {},
  ) {
    this.script = script;
    this.generation = generation;
    this.wordDelayMs = wordDelayMs;
  }

  async generate(request: GenerationRequest): Promise<unknown> {
    this.generationRequests.push(request);
    return this.generation(request);
  }

  async respond(request: NarratorRequest, stream: NarratorStream): Promise<unknown> {
    this.requests.push(request);
    const response = await this.next(request);
    const narration = (response as { narration?: unknown } | null)?.narration;
    if (typeof narration === 'string') {
      for (const word of narration.match(/\s*\S+\s*/g) ?? []) {
        if (this.wordDelayMs) await new Promise((r) => setTimeout(r, this.wordDelayMs));
        stream.narrationDelta(word);
      }
    }
    return response;
  }

  private async next(request: NarratorRequest): Promise<unknown> {
    if (typeof this.script === 'function') return this.script(request);
    const next = this.script[this.requests.length - 1];
    if (next === undefined) throw new Error(`ScriptedNarrator ran out of responses after ${this.script.length}`);
    return next;
  }
}
