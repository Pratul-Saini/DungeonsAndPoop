import { describe, expect, it } from 'vitest';
import {
  apply,
  beginAdventure,
  combatView,
  contentErrors,
  type AdventureState,
  type CombatChoice,
  type EnemyTypeName,
  type NarratorToolCall,
} from './index.ts';
import { skeleton, wren } from './testing.ts';

const begun = beginAdventure(wren, skeleton);
if (!begun.ok) throw new Error(begun.errors.join('\n'));

const enemy = (id: string, type: EnemyTypeName, tier: 'weak' | 'standard' | 'strong' = 'standard'): NarratorToolCall => ({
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
  act(begun.state, [...enemies, { tool: 'start_combat', enemyIds: enemies.map((e) => (e as { entity: { id: string } }).entity.id) }]).state;

const round = (state: AdventureState, choice: CombatChoice) =>
  apply(state, { type: 'resolveCombatRound', choice, narration: 'Steel rings.', suggestedActions: [{ label: 'Onward' }, { label: 'Rest' }] });

const attack = (targetId: string): CombatChoice => ({ type: 'attack', targetId });

describe('start_combat', () => {
  it('opens Combat against the named Enemies, all active, with turn order by initiative', () => {
    const { state, events } = act(begun.state, [enemy('ogre', 'Brute'), enemy('rat', 'Skulker'), { tool: 'start_combat', enemyIds: ['ogre', 'rat'] }]);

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
    const state = act(withCharacter(begun.state, { attributes, inventory }), [enemy('rat', 'Skulker'), { tool: 'start_combat', enemyIds: ['rat'] }]).state;

    expect(combatView(state)!.turnOrder.map((t) => [t.id, t.initiative])[0]).toEqual([first, 2]);
  });
});

describe('a Round', () => {
  it('deals base × scaling − defence, and the same attack under the same conditions always deals the same', () => {
    const results = () => round(inCombatWith(enemy('ogre', 'Brute')), attack('ogre')).events.find((e) => e.type === 'roundResolved');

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

    expect(events).toContainEqual({ type: 'roundResolved', round: 1, results: ['Wren Ashdown hits rat for 6 (8 → 2).', 'rat flees.'] });
    expect(combatView(state)).toMatchObject({ outcome: 'victory', rewards: [], enemies: [{ id: 'rat', state: 'fled', health: 2 }] });
    expect(state.character.xp).toBe(0);
  });

  it('a support Enemy mends its most wounded ally instead of attacking', () => {
    const { events } = round(inCombatWith(enemy('ogre', 'Brute'), enemy('nurse', 'Mender')), attack('ogre'));

    expect(events).toContainEqual({
      type: 'roundResolved',
      round: 1,
      results: ['Wren Ashdown hits ogre for 5 (12 → 7).', 'ogre hits Wren Ashdown for 3 (20 → 17).', 'nurse mends ogre for 3 (7 → 10).'],
    });
  });
});

describe('victory', () => {
  it('marks the Enemy defeated and applies XP, crowns and its drop, then opens a new Scene', () => {
    let state = inCombatWith(enemy('ogre', 'Brute'));
    state = round(state, attack('ogre')).state;
    state = round(state, attack('ogre')).state;
    const { state: won, events } = round(state, attack('ogre'));

    expect(events.at(-3)).toEqual({ type: 'roundResolved', round: 3, results: ['Wren Ashdown hits ogre for 5 (2 → 0).', 'ogre is defeated.'] });
    expect(events.slice(-2)).toEqual([
      { type: 'stateChanged', changes: ['XP 0 → 20', 'Crowns 10 → 14', 'Took Healing Potion'] },
      { type: 'sceneStarted', title: 'After the Combat at saltmarsh' },
    ]);
    expect(combatView(won)).toMatchObject({ outcome: 'victory', enemies: [{ id: 'ogre', state: 'defeated', health: 0 }] });
    expect(won.character).toMatchObject({ xp: 20, crowns: 14, health: 14 });
    expect(won.character.inventory).toContainEqual({ name: 'Healing Potion', kind: 'consumable', type: 'Healing Potion', quantity: 3 });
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
    const won = round(round(round(inCombatWith(enemy('ogre', 'Brute')), attack('ogre')).state, attack('ogre')).state, attack('ogre')).state;
    return act(won, []).state;
  };

  it.each([
    ['an Enemy that does not exist', () => begun.state, /There is no Enemy "ogre"/],
    ['an Enemy already defeated', defeated, /"ogre" has already been defeated/],
    ['while a Combat is under way', () => inCombatWith(enemy('ogre', 'Brute')), /already under way/],
  ])('is refused against %s', (_, state, error) => {
    expect(contentErrors(state(), [{ tool: 'start_combat', enemyIds: ['ogre'] }])).toContainEqual(expect.stringMatching(error));
  });
});
