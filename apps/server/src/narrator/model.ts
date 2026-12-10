import { z } from 'zod';
import type { AdventureState, PlayerAction } from '@dap/engine';
import type { LogEntry } from '../api/schemas.ts';

export interface NarratorRequest {
  adventure: AdventureState;
  recentLog: LogEntry[];
  playerAction: PlayerAction;
}

// Adapters return the model's raw output; the game loop validates it against narratorResponseSchema.
export interface NarratorModel {
  respond(request: NarratorRequest): Promise<unknown>;
}

export const narratorResponseSchema = z.object({
  narration: z.string().min(1),
  suggestedActions: z.array(z.object({ label: z.string().min(1) })).min(2).max(4),
});

