import { describe, expect, it } from 'vitest';
import { beginAdventure, skeletonErrors, type AdventureSkeleton } from './index.ts';
import { location, skeleton as valid, wren } from './testing.ts';

describe('validating an Adventure Skeleton', () => {
  it('accepts a complete, connected Skeleton', () => {
    expect(skeletonErrors(valid)).toEqual([]);
  });

  it.each<[string, Partial<AdventureSkeleton>, RegExp]>([
    [
      'an unreachable location',
      { locations: [location('saltmarsh', ['chapel'], true), location('chapel', []), location('crypt', [])] },
      /crypt.*cannot be reached/,
    ],
    [
      'a connection to a missing location',
      { locations: [...valid.locations.slice(0, 2), location('crypt', ['moon'])] },
      /moon/,
    ],
    ['a missing starting location', { startingLocationId: 'harbour' }, /starting location "harbour"/],
    ['no Safe Location', { locations: valid.locations.map((l) => ({ ...l, safe: false })) }, /Safe Location/],
    [
      'a single path',
      { mainQuest: { ...valid.mainQuest, paths: valid.mainQuest.paths.slice(0, 1) } },
      /at least 2 paths/,
    ],
    ['an unplaced boss', { boss: { ...valid.boss, locationId: 'void' } }, /boss.*"void"/],
    [
      'an unplaced Significant NPC',
      { significantNpcs: [{ ...valid.significantNpcs[0]!, locationId: 'void' }] },
      /Mira Vell.*"void"/,
    ],
    ['no Significant NPCs', { significantNpcs: [] }, /Significant NPC/],
    [
      'an ally who is not a Significant NPC',
      { significantNpcs: [{ ...valid.significantNpcs[0]!, allies: ['nobody'] }] },
      /Mira Vell.*"nobody"/,
    ],
    [
      'duplicate location ids',
      { locations: [...valid.locations, location('chapel', ['saltmarsh'])] },
      /chapel.*more than once/,
    ],
  ])('rejects %s', (_, change, error) => {
    expect(skeletonErrors({ ...valid, ...change }).join('\n')).toMatch(error);
  });
});

describe('beginning an Adventure from a Skeleton', () => {
  it('places the Character at the starting location, the only one discovered, with every connection usable both ways', () => {
    const begun = beginAdventure(wren, valid);
    if (!begun.ok) throw new Error(begun.errors.join('\n'));
    const { state } = begun;

    expect(state.locationId).toBe('saltmarsh');
    expect(state.world.locations.filter((l) => l.discovered).map((l) => l.id)).toEqual(['saltmarsh']);
    expect(state.world.locations.find((l) => l.id === 'crypt')?.connections).toEqual(['chapel']);
    expect(state.world.npcs.map((n) => n.relationship)).toEqual(['Neutral']);
  });

  it('refuses an invalid Skeleton', () => {
    expect(beginAdventure(wren, { ...valid, startingLocationId: 'harbour' })).toMatchObject({ ok: false });
  });
});
