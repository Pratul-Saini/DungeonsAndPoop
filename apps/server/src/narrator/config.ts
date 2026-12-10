import { currentLocation, inCombat } from '@dap/engine';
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

const TRAVEL = 'Take a path onward';
const FIGHT = 'Draw steel on whatever lurks here';

// Offers a Skill Check, travel and a fight, so the dice ledger, the map and Combat can be played without spending quota.
function echoNarrator(): NarratorModel {
  const suggestedActions = [
    { label: 'Listen for the bell again' },
    { label: 'Force the chapel door', check: { targetId: 'chapel-door', attribute: 'Strength', difficulty: 'Hard' } },
    { label: TRAVEL },
    { label: FIGHT },
  ];
  return new ScriptedNarrator(
    ({ adventure, playerAction, skillCheck, combatRound }) => {
      if (combatRound && !skillCheck) {
        const ended = combatRound.outcome ? ' The Combat is over.' : '';
        return {
          narration: `Round ${combatRound.round}: ${combatRound.results.join(' ')}${ended}`,
          suggestedActions,
          toolCalls: [],
        };
      }
      if (playerAction.text === FIGHT) {
        const id = `lurker-${adventure.world.enemies.length + 1}`;
        return {
          narration: 'Something heavy rises from the reeds, dripping and furious.',
          suggestedActions,
          toolCalls: [
            {
              tool: 'create_entity',
              entity: {
                kind: 'enemy',
                id,
                name: 'Reed Lurker',
                description: 'Mud and teeth.',
                type: 'Brute',
                tier: 'weak',
              },
            },
            { tool: 'start_combat', enemyIds: [id] },
          ],
        };
      }
      if (skillCheck) {
        const fellShort = skillCheck.degree === 'Partial Success' || skillCheck.degree === 'Severe Failure';
        const round = combatRound ? ` Round ${combatRound.round}: ${combatRound.results.join(' ')}` : '';
        return {
          narration: `It ends in ${skillCheck.degree.toLowerCase()}. The marsh takes note.${round}`,
          suggestedActions,
          toolCalls: fellShort
            ? [{ tool: 'propose_consequence', tier: 'minor', kind: 'harm', reason: 'A splinter of rotten oak' }]
            : [],
        };
      }
      if (playerAction.text === TRAVEL) {
        const exits = currentLocation(adventure).connections;
        // Varies the path taken, so repeated travel wanders rather than going back and forth.
        const locationId = exits[adventure.chronicle.length % exits.length]!;
        return {
          narration: 'You follow the path through the reeds.',
          suggestedActions,
          toolCalls: [{ tool: 'move_to', locationId }],
        };
      }
      const foe = inCombat(adventure) && adventure.combat!.enemies.find((e) => e.state === 'active');
      if (foe && playerAction.source === 'custom') {
        return {
          narration: `You try it: “${playerAction.text}”.`,
          suggestedActions,
          classification: 'uncertain',
          toolCalls: [
            {
              tool: 'request_skill_check',
              targetId: foe.id,
              attribute: 'Dexterity',
              difficulty: 'Moderate',
              situationalModifier: 0,
              reason: 'A gambit mid-Combat',
            },
          ],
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
