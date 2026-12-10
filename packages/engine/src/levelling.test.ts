import { describe, expect, it } from 'vitest';
import { apply, beginAdventure, characterSheet, type AdventureState, type Character } from './index.ts';
import type { RolledSkillCheck } from './skillCheck.ts';
import { skeleton, wren } from './testing.ts';

function adventureWith(change: Partial<Character> = {}): AdventureState {
  const begun = beginAdventure({ ...wren, ...change }, skeleton);
  if (!begun.ok) throw new Error(begun.errors.join('\n'));
  return begun.state;
}

const success: RolledSkillCheck = {
  targetId: 'trap',
  attribute: 'Dexterity',
  difficulty: 'Hard',
  threshold: 15,
  attributeModifier: 3,
  situationalModifier: 0,
  reason: '',
  roll: 18,
  total: 21,
  degree: 'Success',
};

const rewarded = (state: AdventureState, tier: 'minor' | 'major') =>
  apply(state, {
    type: 'resolvePlayerAction',
    action: { text: 'I work the trap open', source: 'custom' },
    narration: 'The trap springs wide.',
    suggestedActions: [],
    classification: 'uncertain',
    toolCalls: [{ tool: 'propose_reward', tier, reason: 'Freed the eel trap' }],
    skillCheck: { leadIn: 'You kneel.', check: success },
  });

describe('crossing an XP threshold', () => {
  it('levels the Character up, raising maximum health and Resource and granting attribute points', () => {
    // Wren needs 100 XP for level 2; a minor reward pays 25.
    const { state, events } = rewarded(adventureWith({ xp: 90 }), 'minor');

    expect(state.character).toMatchObject({ level: 2, xp: 115, health: 24, resourcePoints: 11, attributePoints: 2 });
    expect(characterSheet(state.character)).toMatchObject({ maxHealth: 24, maxResourcePoints: 11, xpToNextLevel: 250 });
    expect(events.at(-1)).toEqual({
      type: 'levelledUp',
      level: 2,
      changes: ['Max health 20 → 24', 'Max Stamina 9 → 11', '2 attribute points to spend'],
    });
    expect(state.chronicle.at(-1)).toBe('Wren Ashdown reached level 2.');
  });

  it('enters each level crossed at once, teaches the class abilities the Rulebook unlocks there, and stops at level 5', () => {
    // A major reward pays 100, carrying Wren past every threshold up to 700 and beyond.
    const { state, events } = rewarded(adventureWith({ xp: 690 }), 'major');

    expect(events.flatMap((e) => (e.type === 'levelledUp' ? [e.level] : []))).toEqual([2, 3, 4, 5]);
    expect(state.character).toMatchObject({ level: 5, xp: 790, attributePoints: 8 });
    expect(state.character.abilities.map((a) => a.name)).toEqual([
      'Backstab',
      'Evasion',
      'Poisoned Blade',
      'Assassinate',
    ]);
    expect(events.find((e) => e.type === 'levelledUp' && e.level === 3)).toMatchObject({
      changes: expect.arrayContaining(['Learned Poisoned Blade']),
    });
    expect(characterSheet(state.character).xpToNextLevel).toBeUndefined();
  });

  it('can come from discovering a location', () => {
    const { state, events } = apply(adventureWith({ xp: 90 }), {
      type: 'resolvePlayerAction',
      action: { text: 'I wade toward the chapel', source: 'custom' },
      narration: 'Reeds part around you.',
      suggestedActions: [],
      toolCalls: [{ tool: 'move_to', locationId: 'chapel' }],
      classification: 'guaranteed',
    });

    expect(events).toContainEqual({ type: 'stateChanged', changes: ['Discovered chapel', 'XP 90 → 105'] });
    expect(state.character.level).toBe(2);
  });

  it('can come from a Combat victory, entered before the Scene that follows it', () => {
    const ambushed = apply(adventureWith({ xp: 90 }), {
      type: 'resolvePlayerAction',
      action: { text: 'I draw my dagger', source: 'custom' },
      narration: 'It lunges.',
      suggestedActions: [],
      toolCalls: [
        {
          tool: 'create_entity',
          entity: { kind: 'enemy', id: 'rat', name: 'rat', description: 'A rat.', type: 'Skulker', tier: 'weak' },
        },
        { tool: 'start_combat', enemyIds: ['rat'] },
      ],
      classification: 'guaranteed',
    }).state;
    const nearlyDead = {
      ...ambushed,
      world: { ...ambushed.world, enemies: ambushed.world.enemies.map((e) => ({ ...e, health: 1 })) },
    };

    const { state, events } = apply(nearlyDead, {
      type: 'resolveCombatRound',
      choice: { type: 'attack', targetId: 'rat' },
      narration: 'Steel rings.',
      suggestedActions: [],
    });

    expect(state.character.level).toBe(2);
    expect(events.slice(-2).map((e) => e.type)).toEqual(['levelledUp', 'sceneStarted']);
  });
});
