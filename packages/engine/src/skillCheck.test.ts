import { describe, expect, it } from 'vitest';
import {
  announceSkillCheck,
  beginAdventure,
  outcomeErrors,
  rollSkillCheck,
  type Attribute,
  type DegreeOfSuccess,
  type Difficulty,
} from './index.ts';
import { rolls, skeleton, wren } from './testing.ts';

const begun = beginAdventure(wren, skeleton);
if (!begun.ok) throw new Error(begun.errors.join('\n'));
const adventure = begun.state;

const checkRequest = (overrides: Record<string, unknown> = {}) => ({
  tool: 'request_skill_check' as const,
  targetId: 'chapel-door',
  attribute: 'Dexterity' as Attribute,
  difficulty: 'Moderate' as Difficulty,
  situationalModifier: 0,
  reason: 'The hinges are rusted',
  ...overrides,
});

const announce = (overrides: Record<string, unknown> = {}, classification: 'uncertain' | 'guaranteed' = 'uncertain') =>
  announceSkillCheck(adventure, {
    action: { text: 'I slip the latch', source: 'custom' },
    classification,
    toolCalls: [checkRequest(overrides)],
  });

describe('announcing a Skill Check', () => {
  it('commits to the target, attribute, Difficulty threshold and modifiers before any roll', () => {
    expect(announce({ situationalModifier: -2 })).toEqual({
      ok: true,
      check: {
        targetId: 'chapel-door',
        attribute: 'Dexterity',
        difficulty: 'Moderate',
        threshold: 10,
        attributeModifier: 3,
        situationalModifier: -2,
        reason: 'The hinges are rusted',
      },
    });
  });

  it('takes no Skill Check for a routine action, and refuses one if the Narrator asks', () => {
    const routine = {
      action: { text: 'I sit by the fire', source: 'custom' as const },
      classification: 'guaranteed' as const,
    };

    expect(announceSkillCheck(adventure, { ...routine, toolCalls: [] })).toEqual({ ok: true });
    expect(announceSkillCheck(adventure, { ...routine, toolCalls: [checkRequest()] }).ok).toBe(false);
  });

  it('allows at most one Skill Check per Player Action', () => {
    const result = announceSkillCheck(adventure, {
      action: { text: 'I climb and then leap', source: 'custom' },
      classification: 'uncertain',
      toolCalls: [checkRequest(), checkRequest({ attribute: 'Strength' })],
    });

    expect(result.ok).toBe(false);
  });

  it('holds the Narrator to the check a chosen suggestion promised', () => {
    const chosen = {
      text: 'Slip the latch',
      source: 'suggested' as const,
      check: { targetId: 'chapel-door', attribute: 'Dexterity' as const, difficulty: 'Moderate' as const },
    };

    expect(announceSkillCheck(adventure, { action: chosen, toolCalls: [checkRequest()] }).ok).toBe(true);
    expect(
      announceSkillCheck(adventure, { action: chosen, toolCalls: [checkRequest({ difficulty: 'Hard' })] }).ok,
    ).toBe(false);
    expect(announceSkillCheck(adventure, { action: chosen, toolCalls: [] }).ok).toBe(false);
  });

  it.each([3, -3, 0.5])('rejects a situational modifier of %s, outside the balance range', (situationalModifier) => {
    const result = announce({ situationalModifier });
    expect(result.ok).toBe(false);
  });
});

describe('rolling a Skill Check', () => {
  // Wren is a Rogue: Dexterity +3, Strength −1.
  it.each([
    { attribute: 'Dexterity', difficulty: 'Easy', roll: 10, total: 13, degree: 'Exceptional Success' },
    { attribute: 'Dexterity', difficulty: 'Moderate', roll: 7, total: 10, degree: 'Success' },
    { attribute: 'Dexterity', difficulty: 'Moderate', roll: 6, total: 9, degree: 'Partial Success' },
    { attribute: 'Dexterity', difficulty: 'Hard', roll: 9, total: 12, degree: 'Partial Success' },
    { attribute: 'Dexterity', difficulty: 'Hard', roll: 8, total: 11, degree: 'Failure' },
    { attribute: 'Dexterity', difficulty: 'Hard', roll: 4, total: 7, degree: 'Failure' },
    { attribute: 'Dexterity', difficulty: 'Hard', roll: 3, total: 6, degree: 'Severe Failure' },
    { attribute: 'Strength', difficulty: 'Hard', roll: 20, total: 19, degree: 'Exceptional Success' },
    { attribute: 'Dexterity', difficulty: 'Easy', situationalModifier: 2, roll: 1, total: 6, degree: 'Severe Failure' },
  ] as const)('$attribute against $difficulty, rolling $roll, is a $degree', ({ roll, total, degree, ...request }) => {
    const announced = announce(request);
    if (!announced.ok || !announced.check) throw new Error('expected a Skill Check');

    expect(rollSkillCheck(announced.check, rolls(roll))).toMatchObject({ roll, total, degree });
  });
});

describe('narrating a rolled Skill Check', () => {
  const rolled = (degree: DegreeOfSuccess) => ({
    targetId: 'chapel-door',
    attribute: 'Dexterity' as const,
    difficulty: 'Moderate' as const,
    threshold: 10,
    attributeModifier: 3,
    situationalModifier: 0,
    reason: '',
    roll: 10,
    total: 13,
    degree,
  });
  const consequence = {
    tool: 'propose_consequence' as const,
    tier: 'minor' as const,
    kind: 'complication' as const,
    reason: 'The latch clatters',
  };

  it.each([
    { degree: 'Exceptional Success', without: true, with: false },
    { degree: 'Success', without: true, with: false },
    { degree: 'Partial Success', without: false, with: true },
    { degree: 'Failure', without: true, with: true },
    { degree: 'Severe Failure', without: false, with: true },
  ] as const)(
    'a $degree accepts a response without a consequence: $without, with one: $with',
    ({ degree, ...accepts }) => {
      expect(outcomeErrors(rolled(degree), []).length === 0).toBe(accepts.without);
      expect(outcomeErrors(rolled(degree), [consequence]).length === 0).toBe(accepts.with);
    },
  );

  it('refuses a second Skill Check once one has been rolled', () => {
    expect(outcomeErrors(rolled('Success'), [checkRequest()])).not.toEqual([]);
  });
});
