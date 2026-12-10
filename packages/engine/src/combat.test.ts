import { describe, expect, it } from 'vitest';
import {
  apply,
  beginAdventure,
  combatChoiceErrors,
  combatView,
  contentErrors,
  customCombatActionErrors,
  fleeCheck,
  rollSkillCheck,
  type AdventureEvent,
  type AdventureState,
  type CombatChoice,
  type EnemyTypeName,
  type NarratorToolCall,
} from './index.ts';
import { CLASSES } from './rulebook.ts';
import { rolls, skeleton, wren } from './testing.ts';

const begun = beginAdventure(wren, skeleton);
if (!begun.ok) throw new Error(begun.errors.join('\n'));

const enemy = (
  id: string,
  type: EnemyTypeName,
  tier: 'weak' | 'standard' | 'strong' = 'standard',
): NarratorToolCall => ({
  tool: 'create_entity',
  entity: { kind: 'enemy', id, name: id, description: `A ${type}.`, type, tier },
});

const act = (state: AdventureState, toolCalls: NarratorToolCall[]) =>
  apply(state, {
    type: 'resolvePlayerAction',
    action: { text: 'I draw my dagger', source: 'custom' },
    narration: 'They come at you.',
    suggestedActions: [{ label: 'Fight' }, { label: 'Run' }],
    toolCalls,
    classification: 'guaranteed',
  });

// Wren is a Rogue with Dexterity 8, a Dagger and Leather Armor: she strikes for 6 and has physical defence 3.
const inCombatWith = (...enemies: NarratorToolCall[]) =>
  act(begun.state, [
    ...enemies,
    { tool: 'start_combat', enemyIds: enemies.map((e) => (e as { entity: { id: string } }).entity.id) },
  ]).state;

const round = (state: AdventureState, choice: CombatChoice) =>
  apply(state, {
    type: 'resolveCombatRound',
    choice,
    narration: 'Steel rings.',
    suggestedActions: [{ label: 'Onward' }, { label: 'Rest' }],
  });

const attack = (targetId: string): CombatChoice => ({ type: 'attack', targetId });

const results = (events: AdventureEvent[]) => events.flatMap((e) => (e.type === 'roundResolved' ? e.results : []));

describe('start_combat', () => {
  it('opens Combat against the named Enemies, all active, with turn order by initiative', () => {
    const { state, events } = act(begun.state, [
      enemy('ogre', 'Brute'),
      enemy('rat', 'Skulker'),
      { tool: 'start_combat', enemyIds: ['ogre', 'rat'] },
    ]);

    expect(events).toContainEqual({ type: 'combatStarted', enemies: ['ogre', 'rat'] });
    const view = combatView(state)!;
    expect(view.enemies.map((e) => [e.id, e.state])).toEqual([
      ['ogre', 'active'],
      ['rat', 'active'],
    ]);
    // Wren: Dexterity modifier 3 + Dagger 1. Skulker: Dexterity 7 (2). Brute: Dexterity 5 (0).
    expect(view.turnOrder.map((t) => [t.id, t.initiative])).toEqual([
      ['character', 4],
      ['rat', 2],
      ['ogre', 0],
    ]);
  });
});

const withCharacter = (state: AdventureState, change: Partial<AdventureState['character']>): AdventureState => ({
  ...state,
  character: { ...state.character, ...change },
});
const withEnemyHealth = (state: AdventureState, id: string, health: number): AdventureState => ({
  ...state,
  world: { ...state.world, enemies: state.world.enemies.map((e) => (e.id === id ? { ...e, health } : e)) },
});
const unarmed = wren.inventory.filter((i) => i.kind !== 'weapon');

describe('initiative', () => {
  it.each([
    // Both at initiative 2: the Skulker's Dexterity 7 beats the Character's 6.
    ['the higher Dexterity', { ...wren.attributes, Dexterity: 6 }, wren.inventory, 'rat'],
    // Initiative 2 and Dexterity 7 on both sides.
    ['the Character when Dexterity ties too', { ...wren.attributes, Dexterity: 7 }, unarmed, 'character'],
  ])('breaks a tie in favour of %s', (_, attributes, inventory, first) => {
    const state = act(withCharacter(begun.state, { attributes, inventory }), [
      enemy('rat', 'Skulker'),
      { tool: 'start_combat', enemyIds: ['rat'] },
    ]).state;

    expect(combatView(state)!.turnOrder.map((t) => [t.id, t.initiative])[0]).toEqual([first, 2]);
  });
});

describe('a Round', () => {
  it('deals base × scaling − defence, and the same attack under the same conditions always deals the same', () => {
    const results = () =>
      round(inCombatWith(enemy('ogre', 'Brute')), attack('ogre')).events.find((e) => e.type === 'roundResolved');

    // Dagger 4 × 1.6 for Dexterity 8 = 6, less the Brute's 1; the Brute's 6 less Leather Armor's 3.
    expect(results()).toEqual({
      type: 'roundResolved',
      round: 1,
      results: ['Wren Ashdown hits ogre for 5 (12 → 7).', 'ogre hits Wren Ashdown for 3 (20 → 17).'],
    });
    expect(results()).toEqual(results());
  });

  it('halves the damage the Character takes when they defend, down to the minimum of 1', () => {
    const { state, events } = round(inCombatWith(enemy('ogre', 'Brute')), { type: 'defend' });

    expect(events).toContainEqual({
      type: 'roundResolved',
      round: 1,
      results: ['Wren Ashdown defends.', 'ogre hits Wren Ashdown through a raised guard for 1 (20 → 19).'],
    });
    expect(state.character.health).toBe(19);
  });

  it('records the choice as a Combat action, then the narration, then the ledger', () => {
    const { events } = round(inCombatWith(enemy('ogre', 'Brute')), attack('ogre'));

    expect(events.map((e) => e.type)).toEqual(['playerActed', 'narrated', 'roundResolved']);
    expect(events[0]).toEqual({ type: 'playerActed', text: 'Attack ogre', source: 'combat' });
  });
});

describe('Enemy behaviour', () => {
  it('a defensive Enemy guards once it is down to half health', () => {
    const state = withEnemyHealth(inCombatWith(enemy('guard', 'Guardian')), 'guard', 7);

    // Guardian defence 3: half of 6 is 3, so only the minimum gets through.
    expect(round(state, attack('guard')).events).toContainEqual({
      type: 'roundResolved',
      round: 1,
      results: ['Wren Ashdown hits guard through its guard for 1 (7 → 6).', 'guard guards.'],
    });
  });

  it('an intelligent Enemy guards rather than strike at a Character who defends', () => {
    expect(round(inCombatWith(enemy('sly', 'Schemer')), { type: 'defend' }).events).toContainEqual({
      type: 'roundResolved',
      round: 1,
      results: ['Wren Ashdown defends.', 'sly guards.'],
    });
  });

  it('a cowardly Enemy flees once it is down to half health, which ends the Combat without reward', () => {
    const { state, events } = round(inCombatWith(enemy('rat', 'Skulker')), attack('rat'));

    expect(events).toContainEqual({
      type: 'roundResolved',
      round: 1,
      results: ['Wren Ashdown hits rat for 6 (8 → 2).', 'rat flees.'],
    });
    expect(combatView(state)).toMatchObject({
      outcome: 'victory',
      rewards: [],
      enemies: [{ id: 'rat', state: 'fled', health: 2 }],
    });
    expect(state.character.xp).toBe(0);
  });

  it('a support Enemy mends its most wounded ally instead of attacking', () => {
    const { events } = round(inCombatWith(enemy('ogre', 'Brute'), enemy('nurse', 'Mender')), attack('ogre'));

    expect(events).toContainEqual({
      type: 'roundResolved',
      round: 1,
      results: [
        'Wren Ashdown hits ogre for 5 (12 → 7).',
        'ogre hits Wren Ashdown for 3 (20 → 17).',
        'nurse mends ogre for 3 (7 → 10).',
      ],
    });
  });
});

describe('victory', () => {
  it('marks the Enemy defeated and applies XP, crowns and its drop, then opens a new Scene', () => {
    let state = inCombatWith(enemy('ogre', 'Brute'));
    state = round(state, attack('ogre')).state;
    state = round(state, attack('ogre')).state;
    const { state: won, events } = round(state, attack('ogre'));

    expect(events.at(-3)).toEqual({
      type: 'roundResolved',
      round: 3,
      results: ['Wren Ashdown hits ogre for 5 (2 → 0).', 'ogre is defeated.'],
    });
    expect(events.slice(-2)).toEqual([
      { type: 'stateChanged', changes: ['XP 0 → 20', 'Crowns 10 → 14', 'Took Healing Potion'] },
      { type: 'sceneStarted', title: 'After the Combat at saltmarsh' },
    ]);
    expect(combatView(won)).toMatchObject({
      outcome: 'victory',
      enemies: [{ id: 'ogre', state: 'defeated', health: 0 }],
    });
    expect(won.character).toMatchObject({ xp: 20, crowns: 14, health: 14 });
    expect(won.character.inventory).toContainEqual({
      name: 'Healing Potion',
      kind: 'consumable',
      type: 'Healing Potion',
      quantity: 3,
    });
    expect(won.ending).toBeUndefined();
  });
});

describe('Defeat', () => {
  it('comes when the Character falls to 0 health, and ends the Adventure', () => {
    const { state, events } = round(withCharacter(inCombatWith(enemy('ogre', 'Brute')), { health: 2 }), attack('ogre'));

    expect(events.at(-1)).toEqual({
      type: 'roundResolved',
      round: 1,
      results: ['Wren Ashdown hits ogre for 5 (12 → 7).', 'ogre hits Wren Ashdown for 3 (2 → 0).'],
    });
    expect(combatView(state)?.outcome).toBe('defeat');
    expect(state.ending).toBe('Defeat');
  });
});

describe('start_combat when it cannot apply', () => {
  const defeated = () => {
    const won = round(
      round(round(inCombatWith(enemy('ogre', 'Brute')), attack('ogre')).state, attack('ogre')).state,
      attack('ogre'),
    ).state;
    return act(won, []).state;
  };

  it.each([
    ['an Enemy that does not exist', () => begun.state, /There is no Enemy "ogre"/],
    ['an Enemy already defeated', defeated, /"ogre" has already been defeated/],
    ['while a Combat is under way', () => inCombatWith(enemy('ogre', 'Brute')), /already under way/],
  ])('is refused against %s', (_, state, error) => {
    expect(contentErrors(state(), [{ tool: 'start_combat', enemyIds: ['ogre'] }])).toContainEqual(
      expect.stringMatching(error),
    );
  });
});

describe('abilities', () => {
  it('spend their Resource and strike with their modifier, and basic attacks remain once it runs out', () => {
    // Backstab: Dagger 6 × 1.25 = 7, less the Brute's 1. Wren has 4 + Constitution 5 = 9 Stamina.
    const { state, events } = round(inCombatWith(enemy('ogre', 'Brute')), {
      type: 'ability',
      ability: 'Backstab',
      targetId: 'ogre',
    });

    expect(events).toContainEqual(expect.objectContaining({ type: 'playerActed', text: 'Backstab ogre' }));
    expect(results(events)[0]).toBe('Wren Ashdown uses Backstab on ogre for 6 (12 → 6).');
    expect(state.character.resourcePoints).toBe(6);

    const spent = withCharacter(state, { resourcePoints: 2 });
    expect(combatView(spent)!.abilities).toEqual([
      expect.objectContaining({ name: 'Backstab', cost: 3, target: 'enemy', affordable: false }),
      expect.objectContaining({ name: 'Evasion', cost: 2, target: 'self', affordable: true }),
    ]);
    expect(combatChoiceErrors(spent, { type: 'ability', ability: 'Backstab', targetId: 'ogre' })).toEqual([
      'Backstab costs 3 Stamina; Wren Ashdown has 2.',
    ]);
    expect(combatChoiceErrors(spent, attack('ogre'))).toEqual([]);
  });
});

describe('status effects', () => {
  const asMage = (state: AdventureState) =>
    withCharacter(state, { abilities: CLASSES.Mage.abilities, resourcePoints: 10 });
  const asWarrior = (state: AdventureState) =>
    withCharacter(state, { abilities: CLASSES.Warrior.abilities, resourcePoints: 10 });

  it('damage over time lands at the end of each Round, and the effect wears off after its duration', () => {
    const first = round(asMage(inCombatWith(enemy('ogre', 'Brute'), enemy('guard', 'Guardian'))), {
      type: 'ability',
      ability: 'Fireball',
    });

    // Fireball strikes every Enemy against its magical defence: 6 less the Brute's 0 and the Guardian's 1.
    expect(results(first.events)).toEqual([
      'Wren Ashdown uses Fireball on ogre for 6 (12 → 6).',
      'ogre is Burning.',
      'Wren Ashdown uses Fireball on guard for 5 (14 → 9).',
      'guard is Burning.',
      'ogre hits Wren Ashdown for 3 (20 → 17).',
      'guard hits Wren Ashdown for 2 (17 → 15).',
      'ogre suffers Burning for 3 (6 → 3).',
      'guard suffers Burning for 3 (9 → 6).',
    ]);
    expect(combatView(first.state)!.enemies.map((e) => e.statusEffects)).toEqual([
      [{ name: 'Burning', strength: 3, roundsLeft: 1 }],
      [{ name: 'Burning', strength: 3, roundsLeft: 1 }],
    ]);

    const second = round(first.state, { type: 'defend' });
    expect(results(second.events).slice(-4)).toEqual([
      'ogre suffers Burning for 3 (3 → 0).',
      'ogre is defeated.',
      'guard suffers Burning for 3 (6 → 3).',
      'guard is no longer Burning.',
    ]);
    expect(combatView(second.state)!.enemies[1]!.statusEffects).toEqual([]);
  });

  it('Stunned costs the next turn and then ends', () => {
    const { state, events } = round(asWarrior(inCombatWith(enemy('ogre', 'Brute'))), {
      type: 'ability',
      ability: 'Power Strike',
      targetId: 'ogre',
    });

    // Power Strike: 6 × 1.5 = 9, less the Brute's 1.
    expect(results(events)).toEqual([
      'Wren Ashdown uses Power Strike on ogre for 8 (12 → 4).',
      'ogre is Stunned.',
      'ogre is stunned and loses its turn.',
    ]);
    expect(combatView(state)!.enemies[0]!.statusEffects).toEqual([]);
  });

  it('Protected at full strength turns every blow aside for the Round it was raised in', () => {
    const { state, events } = round(inCombatWith(enemy('ogre', 'Brute')), { type: 'ability', ability: 'Evasion' });

    expect(results(events)).toEqual([
      'Wren Ashdown uses Evasion.',
      'Wren Ashdown evades ogre.',
      'Wren Ashdown is no longer Protected.',
    ]);
    expect(state.character).toMatchObject({ health: 20, resourcePoints: 7 });
  });

  it('Weakened cuts the damage dealt, and Slowed pushes its bearer down the turn order', () => {
    const weakened = round(inCombatWith(enemy('sly', 'Schemer')), attack('sly')).state;
    expect(weakened.character.statusEffects).toEqual([{ name: 'Weakened', strength: 0.75, roundsLeft: 1 }]);
    // 6 × 0.75 = 4, less the Schemer's 1, where an unweakened blow dealt 5.
    expect(results(round(weakened, attack('sly')).events)[0]).toBe('Wren Ashdown hits sly for 3 (4 → 1).');

    const slowed = round(asMage(inCombatWith(enemy('ogre', 'Brute'))), {
      type: 'ability',
      ability: 'Ice Bolt',
      targetId: 'ogre',
    }).state;
    // The Brute's initiative of 0 less Slowed's 3.
    expect(combatView(slowed)!.turnOrder.find((t) => t.id === 'ogre')?.initiative).toBe(-3);
  });
});

describe('consumables in Combat', () => {
  it('take the turn and show how many remain, and one that would do nothing cannot be chosen', () => {
    const full = inCombatWith(enemy('ogre', 'Brute'));
    expect(combatView(full)!.consumables).toEqual([
      { name: 'Healing Potion', type: 'Healing Potion', quantity: 2, usable: false },
    ]);
    expect(combatChoiceErrors(full, { type: 'consumable', item: 'Healing Potion' })).toEqual([
      'Healing Potion would do nothing for Wren Ashdown now.',
    ]);

    const { state, events } = round(withCharacter(full, { health: 10 }), {
      type: 'consumable',
      item: 'Healing Potion',
    });

    expect(results(events)).toEqual([
      'Wren Ashdown uses Healing Potion (Health 10 → 20).',
      'ogre hits Wren Ashdown for 3 (20 → 17).',
    ]);
    expect(combatView(state)!.consumables).toEqual([
      { name: 'Healing Potion', type: 'Healing Potion', quantity: 1, usable: true },
    ]);
  });
});

describe('fleeing', () => {
  const flee = (state: AdventureState, roll: number) =>
    apply(state, {
      type: 'resolveCombatRound',
      choice: { type: 'flee' },
      fleeCheck: rollSkillCheck(fleeCheck(state), rolls(roll)),
      narration: 'You run.',
      suggestedActions: [{ label: 'Onward' }, { label: 'Rest' }],
    });

  it.each([
    ['a weaker Enemy', 'weak', 'Easy'],
    ['an Enemy of the same level', 'standard', 'Moderate'],
    ['a stronger Enemy', 'strong', 'Hard'],
  ] as const)(
    'is a Dexterity Skill Check whose Difficulty is set by the encounter, against %s',
    (_, tier, difficulty) => {
      // Enemies are levelled from the Character's level when created.
      const state = act(withCharacter(begun.state, { level: 2 }), [
        enemy('ogre', 'Brute', tier),
        { tool: 'start_combat', enemyIds: ['ogre'] },
      ]).state;
      expect(fleeCheck(state)).toMatchObject({ attribute: 'Dexterity', attributeModifier: 3, difficulty });
    },
  );

  // Against Moderate (10) with Dexterity modifier 3; Wren acts before the Brute.
  it.each([
    ['a Success escapes before the Enemies act', 10, ['Wren Ashdown escapes the Combat (Success).'], 'escape'],
    [
      'a Partial Success escapes once the Enemies have struck',
      5,
      [
        'Wren Ashdown breaks away, but not before the Enemies strike (Partial Success).',
        'ogre hits Wren Ashdown for 3 (20 → 17).',
      ],
      'escape',
    ],
    [
      'a Failure uses the turn',
      2,
      ['Wren Ashdown tries to flee, but is cut off (Failure).', 'ogre hits Wren Ashdown for 3 (20 → 17).'],
      undefined,
    ],
  ])('%s', (_, roll, expected, outcome) => {
    const { state, events } = flee(inCombatWith(enemy('ogre', 'Brute')), roll);

    expect(events.map((e) => e.type).slice(0, 2)).toEqual(['playerActed', 'skillChecked']);
    expect(results(events)).toEqual(expected);
    expect(combatView(state)!.outcome).toBe(outcome);
    if (outcome) {
      expect(events.at(-1)).toEqual({ type: 'sceneStarted', title: 'After the Combat at saltmarsh' });
      expect(state.chronicle.at(-1)).toBe('Wren Ashdown fled from ogre at saltmarsh.');
      expect(state.character.xp).toBe(0);
    }
  });
});

describe('a custom Combat action', () => {
  const gambit = (state: AdventureState, roll: number) =>
    apply(state, {
      type: 'resolvePlayerAction',
      action: { text: 'I kick the brazier into the ogre', source: 'custom' },
      narration: 'Coals fly.',
      suggestedActions: [{ label: 'Onward' }, { label: 'Rest' }],
      classification: 'uncertain',
      skillCheck: {
        leadIn: 'You hook a foot under the brazier.',
        check: rollSkillCheck(
          {
            targetId: 'ogre',
            attribute: 'Dexterity',
            difficulty: 'Moderate',
            threshold: 10,
            attributeModifier: 3,
            situationalModifier: 0,
            reason: 'Kick',
          },
          rolls(roll),
        ),
      },
    });

  it('is resolved by its Skill Check as the Character’s turn, after which the Enemies act', () => {
    const { state, events } = gambit(inCombatWith(enemy('ogre', 'Brute')), 10);

    // A Success strikes at 1.5 × 6 = 9, less the Brute's 1.
    expect(events.map((e) => e.type)).toEqual(['playerActed', 'narrated', 'skillChecked', 'narrated', 'roundResolved']);
    expect(results(events)).toEqual([
      "Wren Ashdown's gambit (Success) hits ogre for 8 (12 → 4).",
      'ogre hits Wren Ashdown for 3 (20 → 17).',
    ]);
    expect(combatView(state)!.round).toBe(1);
  });

  it('wastes the turn on a Failure, and locks that approach', () => {
    const { state, events } = gambit(inCombatWith(enemy('ogre', 'Brute')), 2);

    expect(results(events)[0]).toBe("Wren Ashdown's gambit comes to nothing (Failure).");
    expect(state.retryLocks).toContainEqual(expect.objectContaining({ targetId: 'ogre', attribute: 'Dexterity' }));
  });

  it.each([
    ['a guaranteed action', 'guaranteed', [], /uncertain: request a Skill Check/],
    [
      'a check against something other than an Enemy',
      'uncertain',
      [
        {
          tool: 'request_skill_check',
          targetId: 'mira',
          attribute: 'Dexterity',
          difficulty: 'Easy',
          situationalModifier: 0,
          reason: 'x',
        },
      ],
      /targets an Enemy still in the Combat/,
    ],
    ['any other change', 'uncertain', [{ tool: 'propose_reward', tier: 'minor', reason: 'x' }], /drop propose_reward/],
  ] as const)('refuses %s', (_, classification, toolCalls, error) => {
    expect(
      customCombatActionErrors(inCombatWith(enemy('ogre', 'Brute')), classification, [...toolCalls]),
    ).toContainEqual(expect.stringMatching(error));
  });
});
