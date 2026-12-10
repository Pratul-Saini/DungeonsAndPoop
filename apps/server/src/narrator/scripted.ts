import type { NarratorModel, NarratorRequest } from './model.ts';

type Script = unknown[] | ((request: NarratorRequest) => unknown);

// Fake Narrator so tests and local dev never spend LLM quota.
export class ScriptedNarrator implements NarratorModel {
  readonly requests: NarratorRequest[] = [];
  private readonly script: Script;

  constructor(script: Script) {
    this.script = script;
  }

  async respond(request: NarratorRequest): Promise<unknown> {
    this.requests.push(request);
    if (typeof this.script === 'function') return this.script(request);
    const next = this.script[this.requests.length - 1];
    if (next === undefined) throw new Error(`ScriptedNarrator ran out of responses after ${this.script.length}`);
    return next;
  }
}
