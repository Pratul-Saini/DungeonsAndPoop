import { describe, expect, it } from 'vitest';
import {
  announceSkillCheck,
  apply,
  beginAdventure,
  type AdventureState,
  type Attribute,
  type DegreeOfSuccess,
  type SuggestedAction,
} from './index.ts';
import { skeleton, wren } from './testing.ts';

const begun = beginAdventure(wren, skeleton);
if (!begun.ok) throw new Error(begun.errors.join('\n'));

const door = (attribute: Attribute): SuggestedAction => ({
  label: `Open the door with ${attribute}`,
  check: { targetId: 'chapel-door', attribute, difficulty: 'Moderate' },
});
const suggestions = [door('Dexterity'), door('Strength'), { label: 'Walk away' }];

const attempt = (state: AdventureState, degree: DegreeOfSuccess) =>
  apply(state, {
    type: 'resolvePlayerAction',
    action: { text: 'I slip the latch', source: 'custom' },
    narration: 'The latch holds.',
    suggestedActions: suggestions,
    classification: 'uncertain',
    skillCheck: {
      leadIn: 'You crouch by the latch.',
      check: {
        targetId: 'chapel-door',
        attribute: 'Dexterity',
        difficulty: 'Moderate',
        threshold: 10,
        attributeModifier: 3,
        situationalModifier: 0,
        reason: '',
        roll: 2,
        total: 5,
        degree,
      },
    },
  }).state;

const carryOn = (state: AdventureState) =>
  apply(state, {
    type: 'resolvePlayerAction',
    action: { text: 'I look around', source: 'custom' },
    narration: 'Nothing stirs.',
    suggestedActions: suggestions,
    classification: 'guaranteed',
  }).state;

const withCharacter = (state: AdventureState, change: Partial<AdventureState['character']>) => ({
  ...state,
  character: { ...state.character, ...change },
});
const at = (state: AdventureState, locationId: string) => ({ ...state, locationId });

const lockedLabels = (state: AdventureState) => state.suggestedActions.filter((s) => s.locked).map((s) => s.label);

describe('retry locks', () => {
  it.each([
    { degree: 'Severe Failure', locked: ['Open the door with Dexterity'] },
    { degree: 'Failure', locked: ['Open the door with Dexterity'] },
    { degree: 'Partial Success', locked: [] },
    { degree: 'Success', locked: [] },
  ] as const)('a $degree locks only that attribute against that target: $locked', ({ degree, locked }) => {
    expect(lockedLabels(attempt(begun.state, degree))).toEqual(locked);
  });

  it('rejects a Narrator request for a locked approach, while a different attribute goes ahead', () => {
    const locked = attempt(begun.state, 'Failure');
    const request = (attribute: Attribute) =>
      announceSkillCheck(locked, {
        action: { text: 'I try the door again', source: 'custom' },
        classification: 'uncertain',
        toolCalls: [
          {
            tool: 'request_skill_check',
            targetId: 'chapel-door',
            attribute,
            difficulty: 'Moderate',
            situationalModifier: 0,
            reason: '',
          },
        ],
      });

    expect(request('Dexterity').ok).toBe(false);
    expect(request('Strength').ok).toBe(true);
  });

  it('keeps the lock while circumstances stay the same, even after using up an item', () => {
    const locked = attempt(begun.state, 'Failure');
    const usedUp = withCharacter(locked, { inventory: locked.character.inventory.slice(1) });

    expect(lockedLabels(carryOn(carryOn(usedUp)))).toEqual(['Open the door with Dexterity']);
  });

  it.each([
    {
      change: 'gaining an item',
      after: (s: AdventureState) =>
        withCharacter(s, {
          inventory: [...s.character.inventory, { name: 'Oil flask', kind: 'consumable', type: 'Elixir', quantity: 1 }],
        }),
    },
    {
      change: 'gaining more of an item already carried',
      after: (s: AdventureState) =>
        withCharacter(s, {
          inventory: s.character.inventory.map((item, i) =>
            i === 0 ? { ...item, quantity: item.quantity + 1 } : item,
          ),
        }),
    },
    {
      change: 'using up an item and later gaining it back',
      after: (s: AdventureState) =>
        withCharacter(carryOn(withCharacter(s, { inventory: s.character.inventory.slice(1) })), {
          inventory: s.character.inventory,
        }),
    },
    { change: 'levelling up', after: (s: AdventureState) => withCharacter(s, { level: s.character.level + 1 }) },
    {
      change: 'a Relationship level changing',
      after: (s: AdventureState) => ({
        ...s,
        world: { ...s.world, npcs: s.world.npcs.map((npc) => ({ ...npc, relationship: 'Unfriendly' as const })) },
      }),
    },
    {
      change: 'leaving the location and returning',
      after: (s: AdventureState) => at(carryOn(at(s, 'chapel')), s.locationId),
    },
  ])('clears the lock on $change', ({ after }) => {
    const locked = attempt(begun.state, 'Failure');

    expect(lockedLabels(carryOn(after(locked)))).toEqual([]);
  });
});
