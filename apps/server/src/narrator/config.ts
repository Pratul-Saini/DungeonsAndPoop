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

// Offers a suggestion with a Skill Check, so the dice ledger can be played without spending quota.
function echoNarrator(): NarratorModel {
  const suggestedActions = [
    { label: 'Listen for the bell again' },
    { label: 'Force the chapel door', check: { targetId: 'chapel-door', attribute: 'Strength', difficulty: 'Hard' } },
  ];
  return new ScriptedNarrator(
    ({ playerAction, skillCheck }) => {
      if (skillCheck) {
        const fellShort = skillCheck.degree === 'Partial Success' || skillCheck.degree === 'Severe Failure';
        return {
          narration: `It ends in ${skillCheck.degree.toLowerCase()}. The marsh takes note.`,
          suggestedActions,
          toolCalls: fellShort ? [{ tool: 'propose_consequence', tier: 'minor', kind: 'harm', reason: 'A splinter of rotten oak' }] : [],
        };
      }
      const check = playerAction.check;
      return {
        narration: `You resolve to act: “${playerAction.text}”. The marsh holds its breath, and for a moment nothing answers but the distant bell.`,
        suggestedActions,
        toolCalls: check
          ? [{ tool: 'request_skill_check', ...check, situationalModifier: 0, reason: 'The door is swollen with damp' }]
          : [],
        ...(playerAction.source === 'custom' && { classification: 'guaranteed' }),
      };
    },
    { wordDelayMs: 40 },
  );
}
