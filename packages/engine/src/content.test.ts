import { describe, expect, it } from 'vitest';
import {
  allowedRarities,
  apply,
  beginAdventure,
  characterSheet,
  contentErrors,
  enemyStats,
  type AdventureState,
  type NarratorToolCall,
  type Rarity,
  type RolledSkillCheck,
} from './index.ts';
import { skeleton, wren } from './testing.ts';

const begun = beginAdventure(wren, skeleton);
if (!begun.ok) throw new Error(begun.errors.join('\n'));
const adventure = () => begun.state;

const act = (state: AdventureState, toolCalls: NarratorToolCall[]) =>
  apply(state, {
    type: 'resolvePlayerAction',
    action: { text: 'I search the reeds', source: 'custom' },
    narration: 'Something glints.',
    suggestedActions: [{ label: 'Look around' }],
    toolCalls,
    classification: 'guaranteed',
  }).state;

const strongbox: NarratorToolCall = {
  tool: 'create_entity',
  entity: {
    kind: 'container',
    id: 'strongbox',
    name: 'a smuggler’s strongbox',
    contents: [
      { name: 'Eelbone Dagger', kind: 'weapon', type: 'Dagger', rarity: 'Uncommon' },
      { name: 'Healing Potion', kind: 'consumable', type: 'Healing Potion' },
    ],
  },
};
const take = (item: string): NarratorToolCall => ({ tool: 'transfer_item', item, from: 'strongbox', to: 'character' });

describe('a container opened for the first time', () => {
  it('is filled with what the Narrator names, and taken items get their numbers from type and rarity', () => {
    const state = act(adventure(), [strongbox, take('Eelbone Dagger'), take('Healing Potion')]);
    const dagger = state.character.inventory.find((i) => i.name === 'Eelbone Dagger')!;
    const equipped = { ...state.character, inventory: [{ ...dagger, equipped: true }] };

    expect(state.character.inventory).toContainEqual({
      name: 'Healing Potion',
      kind: 'consumable',
      type: 'Healing Potion',
      quantity: 3,
    });
    // Dagger 4 + Dexterity modifier 3 + Uncommon 1.
    expect(characterSheet(equipped).attackDamage).toBe(8);
    expect(state.world.containers).toEqual([
      { id: 'strongbox', name: 'a smuggler’s strongbox', locationId: 'saltmarsh', items: [] },
    ]);
  });
});

describe('an opened container', () => {
  it('keeps what is left in it, and cannot be filled again, so taken loot never reappears', () => {
    const looted = act(adventure(), [strongbox, take('Eelbone Dagger')]);

    expect(contentErrors(looted, [strongbox])).toEqual([
      expect.stringMatching(/already opened and now holds Healing Potion/),
    ]);
    expect(contentErrors(looted, [take('Eelbone Dagger')])).toEqual([
      'a smuggler’s strongbox holds no Eelbone Dagger.',
    ]);
  });
});

const chestWith = (rarity: Rarity): NarratorToolCall => ({
  tool: 'create_entity',
  entity: {
    kind: 'container',
    id: 'reliquary',
    name: 'a reliquary',
    contents: [{ name: 'Saint’s Blade', kind: 'weapon', type: 'Sword', rarity }],
  },
});
const atLevel = (level: number) => ({ ...adventure(), character: { ...wren, level } });

describe('rarity bands', () => {
  it.each([
    [1, 'Uncommon', true],
    [1, 'Rare', false],
    [3, 'Rare', true],
    [5, 'Epic', true],
    [5, 'Legendary', false],
  ] as const)('at level %i, %s loot is allowed: %s', (level, rarity, allowed) => {
    expect(contentErrors(atLevel(level), [chestWith(rarity)])).toHaveLength(allowed ? 0 : 1);
  });

  it('allow a Legendary item only as the boss’s drop or a main-quest reward', () => {
    expect(contentErrors(atLevel(5), [chestWith('Legendary')])).toEqual([
      expect.stringMatching(/boss's drop or a main-quest reward/),
    ]);
    expect(allowedRarities(1, 'bossDrop')).toContain('Legendary');
    expect(allowedRarities(1, 'mainQuestReward')).toContain('Legendary');
  });
});

describe('transferring an item', () => {
  it.each([
    ['from a container somewhere else', 'chapel', [take('Eelbone Dagger')], /no container "strongbox" here/],
    ['that was never there', 'saltmarsh', [take('Crown of the Deep')], /holds no Crown of the Deep/],
    [
      'between two containers',
      'saltmarsh',
      [{ tool: 'transfer_item', item: 'Healing Potion', from: 'strongbox', to: 'reliquary' }],
      /one end must be/,
    ],
  ] as [string, string, NarratorToolCall[], RegExp][])('is refused %s', (_, locationId, calls, error) => {
    const opened = { ...act(adventure(), [strongbox]), locationId };
    expect(contentErrors(opened, calls)).toEqual([expect.stringMatching(error)]);
  });

  it('refuses a second, different item under a name already held', () => {
    const decoy: NarratorToolCall = {
      tool: 'create_entity',
      entity: {
        kind: 'container',
        id: 'crate',
        name: 'a crate',
        contents: [{ name: 'Dagger', kind: 'weapon', type: 'Dagger', rarity: 'Common' }],
      },
    };
    expect(
      contentErrors(adventure(), [decoy, { tool: 'transfer_item', item: 'Dagger', from: 'crate', to: 'character' }]),
    ).toEqual(['Wren Ashdown already holds a Dagger.']);
  });

  it('leaves one item at a time in a container, where it stays, unequipped', () => {
    const leave = (item: string): NarratorToolCall => ({
      tool: 'transfer_item',
      item,
      from: 'character',
      to: 'strongbox',
    });
    const state = act(adventure(), [strongbox, leave('Dagger'), leave('Healing Potion')]);

    expect(state.character.inventory.map(({ name, quantity }) => [name, quantity])).toEqual([
      ['Leather Armor', 1],
      ['Healing Potion', 1],
    ]);
    expect(state.world.containers[0]?.items).toEqual([
      { name: 'Eelbone Dagger', kind: 'weapon', type: 'Dagger', rarity: 'Uncommon', quantity: 1 },
      { name: 'Healing Potion', kind: 'consumable', type: 'Healing Potion', quantity: 2 },
      { name: 'Dagger', kind: 'weapon', type: 'Dagger', quantity: 1 },
    ]);
  });
});

const rolled = (
  degree: RolledSkillCheck['degree'],
  difficulty: RolledSkillCheck['difficulty'] = 'Hard',
): RolledSkillCheck => ({
  targetId: 'eel-trap',
  attribute: 'Dexterity',
  difficulty,
  threshold: 15,
  attributeModifier: 3,
  situationalModifier: 0,
  reason: '',
  roll: 14,
  total: 17,
  degree,
});
const reward = (tier: 'minor' | 'moderate' | 'major'): NarratorToolCall => ({
  tool: 'propose_reward',
  tier,
  reason: 'Freed the eel trap',
});

describe('a proposed reward', () => {
  it('is turned by the engine into XP and crowns, and chronicled', () => {
    const { state, events } = apply(adventure(), {
      type: 'resolvePlayerAction',
      action: { text: 'I work the trap open', source: 'custom' },
      narration: 'The trap springs wide.',
      suggestedActions: [],
      classification: 'uncertain',
      toolCalls: [reward('major')],
      skillCheck: { leadIn: 'You kneel.', check: rolled('Success') },
    });

    expect(state.character).toMatchObject({ xp: 100, crowns: 40 });
    expect(state.chronicle).toContain('A major reward: Freed the eel trap.');
    expect(events).toContainEqual({ type: 'stateChanged', changes: ['XP 0 → 100', 'Crowns 10 → 40'] });
  });

  it.each([
    ['without a Skill Check', [reward('minor')], undefined, /succeeded in this same action/],
    ['after a Failure', [reward('minor')], rolled('Failure'), /succeeded in this same action/],
    [
      'above what the Difficulty justifies',
      [reward('major')],
      rolled('Success', 'Easy'),
      /Easy challenge earns at most a minor/,
    ],
    ['twice in one action', [reward('minor'), reward('minor')], rolled('Success'), /at most one reward/],
  ] as [string, NarratorToolCall[], RolledSkillCheck | undefined, RegExp][])(
    'is refused %s',
    (_, calls, check, error) => {
      expect(contentErrors(adventure(), calls, check)).toContainEqual(expect.stringMatching(error));
    },
  );
});

describe('a created Enemy', () => {
  it.each([
    [1, 'weak', 1],
    [3, 'strong', 4],
    [5, 'strong', 4],
  ] as const)('for a level %i Character, a %s one is level %i, below the boss', (level, tier, enemyLevel) => {
    const state = act(atLevel(level), [
      {
        tool: 'create_entity',
        entity: { kind: 'enemy', id: 'eel', name: 'Marsh Eel', description: 'Teeth.', type: 'Skulker', tier },
      },
    ]);
    expect(state.world.enemies[0]?.level).toBe(enemyLevel);
  });

  it('has every number derived from its type and level, starting at full health', () => {
    const state = act(atLevel(3), [
      {
        tool: 'create_entity',
        entity: { kind: 'enemy', id: 'brute', name: 'Bog Ogre', description: 'Huge.', type: 'Brute', tier: 'standard' },
      },
    ]);
    expect(state.world.enemies[0]).toMatchObject({ level: 3, health: 20, locationId: 'saltmarsh' });
    expect(enemyStats(state.world.enemies[0]!)).toEqual({
      behaviour: 'aggressive',
      maxHealth: 20,
      attackDamage: 8,
      physicalDefense: 2,
      magicalDefense: 1,
      dexterity: 5,
      initiative: 0,
    });
  });
});

describe('a created NPC', () => {
  it('stays at the current location as a Neutral NPC, and its id cannot be reused', () => {
    const npc: NarratorToolCall = {
      tool: 'create_entity',
      entity: {
        kind: 'npc',
        id: 'tam',
        name: 'Tam',
        description: 'A patron.',
        role: 'Eel-catcher',
        personality: 'Gruff',
        motivations: 'Lost his boat.',
        knowledge: 'Where the boat sank.',
      },
    };
    const state = act(adventure(), [npc]);

    expect(state.world.npcs.find((n) => n.id === 'tam')).toMatchObject({
      locationId: 'saltmarsh',
      relationship: 'Neutral',
    });
    expect(contentErrors(state, [npc])).toEqual([expect.stringMatching(/"tam" is already in use/)]);
  });
});
