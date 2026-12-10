import { z } from 'zod';
import type { AdventureState, PlayerAction } from '@dap/engine';
import type { LogEntry } from '../api/schemas.ts';

export interface NarratorRequest {
  adventure: AdventureState;
  recentLog: LogEntry[];
  playerAction: PlayerAction;
}

export interface NarratorStream {
  narrationDelta(text: string): void;
}

// Returns raw output because model output can't be trusted until the game loop validates it.
export interface NarratorModel {
  respond(request: NarratorRequest, stream: NarratorStream): Promise<unknown>;
}

export const narratorResponseSchema = z.object({
  narration: z.string().min(1),
  suggestedActions: z.array(z.object({ label: z.string().min(1) })).min(2).max(4),
});
