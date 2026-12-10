import { GeminiNarrator } from './gemini.ts';
import type { NarratorModel } from './model.ts';
import { ScriptedNarrator } from './scripted.ts';

export const DEFAULT_GEMINI_MODEL = 'gemini-flash-lite-latest';

// Swapping Narrators is configuration only; a key alone is enough to opt into Gemini.
export function narratorFromEnv(env: NodeJS.ProcessEnv): NarratorModel {
  const kind = env.NARRATOR ?? (env.GEMINI_API_KEY ? 'gemini' : 'scripted');
  switch (kind) {
    case 'gemini':
      if (!env.GEMINI_API_KEY) throw new Error('NARRATOR=gemini needs GEMINI_API_KEY to be set');
      return new GeminiNarrator(env.GEMINI_API_KEY, env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL);
    case 'scripted':
      return echoNarrator();
    default:
      throw new Error(`Unknown NARRATOR "${kind}": use "gemini" or "scripted"`);
  }
}

function echoNarrator(): NarratorModel {
  return new ScriptedNarrator(
    ({ playerAction }) => ({
      narration: `You resolve to act: “${playerAction.text}”. The marsh holds its breath, and for a moment nothing answers but the distant bell.`,
      suggestedActions: [{ label: 'Listen for the bell again' }, { label: 'Wade toward the chapel' }],
      classification: 'guaranteed',
    }),
    { wordDelayMs: 40 },
  );
}
