import { DatabaseSync } from 'node:sqlite';
import { CLASSES } from '@dap/engine';
import { describe, expect, it } from 'vitest';
import { ACTION_NOT_USED_UP, ROLL_STANDS } from './gameLoop.ts';
import { ScriptedNarrator } from './narrator/scripted.ts';
import { AdventureStore } from './store.ts';
import { createAdventure, ferryman, getAdventure, parseSse, startApp, submit, wren, type App } from './testing.ts';

const ambush = (tier = 'standard') => ({
  ...ferryman,
  toolCalls: [
    {
      tool: 'create_entity',
      entity: { kind: 'enemy', id: 'ogre', name: 'Bog Ogre', description: 'Huge.', type: 'Brute', tier },
    },
    { tool: 'start_combat', enemyIds: ['ogre'] },
  ],
});
const described = {
  narration: 'Steel meets hide.',
  suggestedActions: [{ label: 'Search the body' }, { label: 'Move on' }],
};

const playRound = (app: App, id: string, choice: object) =>
  app.inject({ method: 'POST', url: `/api/adventures/${id}/actions`, payload: { kind: 'combat', choice } });
const attackOgre = { type: 'attack', targetId: 'ogre' };

describe('a Combat', () => {
  it('is fought Round by Round with one Narrator call each, and victory pays rewards that are kept', async () => {
    const db = new DatabaseSync(':memory:');
    const narrator = new ScriptedNarrator([ambush(), described, described, described]);
    const app = startApp(narrator, new AdventureStore(db));
    const id = await createAdventure(app);
    await submit(app, id, 'I wade into the reeds');
    expect((await getAdventure(app, id)).combat).toMatchObject({
      round: 0,
      enemies: [{ id: 'ogre', state: 'active' }],
    });

    for (const n of [1, 2, 3]) {
      await playRound(app, id, attackOgre);
      expect(narrator.requests).toHaveLength(1 + n);
    }

    const view = await getAdventure(app, id);
    expect(view.combat).toMatchObject({
      round: 3,
      outcome: 'victory',
      rewards: ['XP 0 → 20', 'Crowns 10 → 14', 'Took Healing Potion'],
    });
    expect(view.character).toMatchObject({ xp: 20, crowns: 14 });
    expect(view.log.filter((e: { kind: string }) => e.kind === 'round').map((e: { round: number }) => e.round)).toEqual(
      [1, 2, 3],
    );
    const restarted = startApp(new ScriptedNarrator([]), new AdventureStore(db));
    expect(await getAdventure(restarted, id)).toEqual(view);
  });

  it('gives the Narrator the resolved Round to describe, and refuses any change it proposes', async () => {
    const meddling = { ...described, toolCalls: [{ tool: 'propose_reward', tier: 'major', reason: 'A great blow' }] };
    const narrator = new ScriptedNarrator([ambush(), meddling, meddling]);
    const app = startApp(narrator);
    const id = await createAdventure(app);
    await submit(app, id, 'I wade into the reeds');
    const before = await getAdventure(app, id);

    const events = parseSse((await playRound(app, id, attackOgre)).payload);

    expect(narrator.requests[1]?.combatRound).toEqual({
      round: 1,
      results: ['Wren Ashdown hits Bog Ogre for 5 (12 → 7).', 'Bog Ogre hits Wren Ashdown for 3 (20 → 17).'],
    });
    expect(narrator.requests[2]?.retry?.errors).toContainEqual(expect.stringMatching(/only described/));
    expect(events.at(-1)?.data).toMatchObject({ message: ACTION_NOT_USED_UP, actionConsumed: false });
    expect(await getAdventure(app, id)).toEqual(before);
  });

  it('holds the Player to Combat choices or their own action until it ends, and takes no Combat choice outside one', async () => {
    const app = startApp(new ScriptedNarrator([ambush()]));
    const id = await createAdventure(app);

    expect((await playRound(app, id, attackOgre)).statusCode).toBe(409);
    await submit(app, id, 'I wade into the reeds');
    const suggested = await app.inject({
      method: 'POST',
      url: `/api/adventures/${id}/actions`,
      payload: { kind: 'suggested', index: 0 },
    });
    expect(suggested.statusCode).toBe(409);
    expect((await playRound(app, id, { type: 'attack', targetId: 'mira' })).statusCode).toBe(409);
  });

  it('ends the Adventure in Defeat at 0 health, after which nothing more can be done', async () => {
    // A Mage strikes a strong Bog Ogre for 3 and takes 6 a Round, so falls in the fourth.
    const epilogue = { narration: 'The marsh kept you.' };
    const narrator = new ScriptedNarrator([ambush('strong'), described, described, described, described, epilogue]);
    const app = startApp(narrator);
    const id = await createAdventure(app, { ...wren, class: 'Mage', attributes: CLASSES.Mage.recommendedSpread });
    await submit(app, id, 'I wade into the reeds');

    for (let n = 0; n < 4; n++) await playRound(app, id, attackOgre);

    const view = await getAdventure(app, id);
    expect(view).toMatchObject({
      ending: { kind: 'Defeat', epilogue: epilogue.narration },
      character: { health: 0 },
      combat: { outcome: 'defeat' },
    });
    expect(narrator.requests.at(-1)?.ending).toBe('Defeat');
    expect((await submit(app, id, 'I crawl away')).statusCode).toBe(409);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `/api/adventures/${id}/commands`,
          payload: { type: 'consume', item: 'Healing Potion' },
        })
      ).statusCode,
    ).toBe(409);
  });
});

describe('leaving the menu', () => {
  it('fleeing rolls Dexterity against the encounter, and a Success ends the Combat in an escape', async () => {
    const narrator = new ScriptedNarrator([ambush(), described]);
    const app = startApp(narrator, undefined, () => 10);
    const id = await createAdventure(app);
    await submit(app, id, 'I wade into the reeds');

    const events = parseSse((await playRound(app, id, { type: 'flee' })).payload);

    expect(events.find((e) => e.type === 'skillCheckResolved')?.data.check).toMatchObject({
      attribute: 'Dexterity',
      difficulty: 'Moderate',
      roll: 10,
    });
    expect(narrator.requests[1]?.combatRound).toEqual({
      round: 1,
      results: ['Wren Ashdown escapes the Combat (Success).'],
      outcome: 'escape',
    });
    expect((await getAdventure(app, id)).combat).toMatchObject({
      outcome: 'escape',
      enemies: [{ id: 'ogre', state: 'active' }],
    });
  });

  it('a flee roll the Player has seen stands even when the Narrator fails to describe it, so it cannot be rerolled', async () => {
    const meddling = { ...described, toolCalls: [{ tool: 'propose_reward', tier: 'major', reason: 'x' }] };
    const app = startApp(new ScriptedNarrator([ambush(), meddling, meddling]), undefined, () => 2);
    const id = await createAdventure(app);
    await submit(app, id, 'I wade into the reeds');

    const events = parseSse((await playRound(app, id, { type: 'flee' })).payload);

    expect(events.at(-1)?.data).toMatchObject({ message: ROLL_STANDS, actionConsumed: true });
    const { combat } = await getAdventure(app, id);
    expect(combat.round).toBe(1);
    expect(combat.outcome).toBeUndefined();
  });

  it('a custom action in Combat is a Skill Check that takes the Character’s turn, within two Narrator calls', async () => {
    const gambit = {
      narration: 'You eye the brazier.',
      suggestedActions: described.suggestedActions,
      classification: 'uncertain',
      toolCalls: [
        {
          tool: 'request_skill_check',
          targetId: 'ogre',
          attribute: 'Dexterity',
          difficulty: 'Moderate',
          situationalModifier: 0,
          reason: 'Kick',
        },
      ],
    };
    const narrator = new ScriptedNarrator([ambush(), gambit, described]);
    const app = startApp(narrator, undefined, () => 10);
    const id = await createAdventure(app);
    await submit(app, id, 'I wade into the reeds');

    await submit(app, id, 'I kick the brazier into the ogre');

    expect(narrator.requests).toHaveLength(3);
    expect(narrator.requests[2]?.combatRound).toEqual({
      round: 1,
      results: [
        "Wren Ashdown's gambit (Success) hits Bog Ogre for 8 (12 → 4).",
        'Bog Ogre hits Wren Ashdown for 3 (20 → 17).',
      ],
    });
    const view = await getAdventure(app, id);
    expect(view.combat).toMatchObject({ round: 1, enemies: [{ id: 'ogre', health: 4 }] });
    expect(view.log.at(-1)).toEqual({ kind: 'round', round: 1, events: narrator.requests[2]?.combatRound?.results });
  });
});
