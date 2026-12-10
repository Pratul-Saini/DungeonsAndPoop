import type { AdventureState, Classification, NarratorToolCall, PlayerAction } from './adventure.ts';
import { isLocked } from './retryLocks.ts';
import {
  attributeModifier,
  BALANCE,
  DIFFICULTIES,
  type Attribute,
  type DegreeOfSuccess,
  type Difficulty,
} from './rulebook.ts';

// Rolls 1–20; injected so tests and the game loop decide where randomness comes from.
export type Dice = () => number;

export interface SkillCheck {
  targetId: string;
  attribute: Attribute;
  difficulty: Difficulty;
  threshold: number;
  attributeModifier: number;
  situationalModifier: number;
  reason: string;
  roll?: number;
  total?: number;
  degree?: DegreeOfSuccess;
}

export type RolledSkillCheck = Required<SkillCheck>;

type SkillCheckRequest = Extract<NarratorToolCall, { tool: 'request_skill_check' }>;

export interface NarratorProposal {
  action: PlayerAction;
  classification?: Classification;
  toolCalls: NarratorToolCall[];
}

export type AnnounceResult = { ok: true; check?: SkillCheck } | { ok: false; errors: string[] };

const NEEDS_CONSEQUENCE: DegreeOfSuccess[] = ['Partial Success', 'Severe Failure'];
const FELL_SHORT: DegreeOfSuccess[] = ['Partial Success', 'Failure', 'Severe Failure'];

// Checks the Narrator's first response, so the Skill Check is fixed before the die is rolled.
// Messages are fed back to the Narrator on a retry, so they say what to fix.
export function announceSkillCheck(
  state: AdventureState,
  { action, classification, toolCalls }: NarratorProposal,
): AnnounceResult {
  const requests = toolCalls.filter((c): c is SkillCheckRequest => c.tool === 'request_skill_check');
  const [request] = requests;
  const errors: string[] = [];

  if (requests.length > 1) errors.push('Request at most one Skill Check per Player Action.');
  if (request && classification === 'guaranteed') {
    errors.push('A guaranteed action needs no Skill Check: classify it uncertain, or drop request_skill_check.');
  }
  if (request && classification === 'impossible') errors.push('An impossible action is refused without a Skill Check.');
  if (!request && classification === 'uncertain') errors.push('An uncertain action needs a request_skill_check.');
  if (action.check) {
    const { targetId, attribute, difficulty } = action.check;
    const promised = `${attribute} against "${targetId}" at ${difficulty}`;
    if (!request) errors.push(`The Player chose a suggestion that promised a Skill Check (${promised}); request it.`);
    else if (request.targetId !== targetId || request.attribute !== attribute || request.difficulty !== difficulty) {
      errors.push(`The Player chose a suggestion that promised ${promised}; request exactly that check.`);
    }
  }
  if (request && isLocked(state, request)) {
    errors.push(
      `${request.attribute} against "${request.targetId}" already failed and is locked until the Character's circumstances change; try a different attribute or approach.`,
    );
  }
  if (toolCalls.some((c) => c.tool === 'propose_consequence')) {
    errors.push('propose_consequence only follows a rolled Skill Check that fell short of Success.');
  }
  const { min, max } = BALANCE.situationalModifier;
  if (
    request &&
    !(
      Number.isInteger(request.situationalModifier) &&
      request.situationalModifier >= min &&
      request.situationalModifier <= max
    )
  ) {
    errors.push(`situationalModifier must be a whole number from ${min} to ${max}.`);
  }
  if (errors.length) return { ok: false, errors };
  if (!request) return { ok: true };

  return {
    ok: true,
    check: {
      targetId: request.targetId,
      attribute: request.attribute,
      difficulty: request.difficulty,
      threshold: DIFFICULTIES[request.difficulty],
      attributeModifier: attributeModifier(state.character.attributes[request.attribute]),
      situationalModifier: request.situationalModifier,
      reason: request.reason,
    },
  };
}

export function rollSkillCheck(check: SkillCheck, dice: Dice): RolledSkillCheck {
  const roll = dice();
  const total = roll + check.attributeModifier + check.situationalModifier;
  return { ...check, roll, total, degree: degreeOfSuccess(roll, total, check.threshold) };
}

// Checks the Narrator's second response, which narrates the rolled result.
export function outcomeErrors(check: RolledSkillCheck, toolCalls: NarratorToolCall[]): string[] {
  const errors: string[] = [];
  const consequences = toolCalls.filter((c) => c.tool === 'propose_consequence');
  if (toolCalls.some((c) => c.tool === 'request_skill_check')) {
    errors.push('The Skill Check has already been rolled; do not request another.');
  }
  if (NEEDS_CONSEQUENCE.includes(check.degree) && !consequences.length) {
    errors.push(`A ${check.degree} needs a propose_consequence describing its cost or complication.`);
  }
  if (consequences.length && !FELL_SHORT.includes(check.degree)) {
    errors.push(`A ${check.degree} carries no consequence; drop propose_consequence.`);
  }
  if (consequences.length > 1) errors.push('Propose at most one consequence.');
  return errors;
}

// A Partial Success still achieves what was intended, at a cost.
export function succeeded(check?: RolledSkillCheck): check is RolledSkillCheck {
  return !!check && ['Exceptional Success', 'Success', 'Partial Success'].includes(check.degree);
}

function degreeOfSuccess(roll: number, total: number, threshold: number): DegreeOfSuccess {
  if (roll === 20) return 'Exceptional Success';
  if (roll === 1) return 'Severe Failure';
  if (total >= threshold + 8) return 'Exceptional Success';
  if (total >= threshold) return 'Success';
  if (total >= threshold - 3) return 'Partial Success';
  if (total >= threshold - 8) return 'Failure';
  return 'Severe Failure';
}
