import { useEffect, useState } from 'react';
import type { AdventureSummary } from '@dap/server/api';
import { listAdventures } from './api.ts';
import { adventureHref, NEW_ADVENTURE_HREF } from './routes.ts';

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];

function lastPlayed(iso: string): string {
  const seconds = (new Date(iso).getTime() - Date.now()) / 1000;
  const [unit, size] = UNITS.find(([, size]) => Math.abs(seconds) >= size) ?? ['second', 1];
  return Math.abs(seconds) < 60 ? 'just now' : relative.format(Math.round(seconds / size), unit);
}

export function LibraryPage() {
  const [adventures, setAdventures] = useState<AdventureSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listAdventures().then(setAdventures, (e: Error) => setError(e.message));
  }, []);

  return (
    <div className="book">
      <header className="runhead">
        <span className="sc">Dungeons &amp; Poop</span> · The Library
      </header>
      <main className="shelf-wrap">
        <h1 className="shelf-title">Your Adventures</h1>
        {error && <p className="slip">{error}</p>}
        <ol className="shelf">
          <li>
            <a className="volume volume-new" href={NEW_ADVENTURE_HREF}>
              <span className="volume-plus">✒</span>
              <span className="volume-title">Begin a new Adventure</span>
              <span className="volume-meta">Create a Character</span>
            </a>
          </li>
          {adventures?.map((a) => (
            <li key={a.id}>
              <a className="volume" href={adventureHref(a.id)}>
                <span className="volume-title">{a.title}</span>
                <span className="volume-rule">❦</span>
                <span className="volume-character">{a.character.name}</span>
                <span className="volume-meta">
                  {a.character.class} · Level {a.character.level}
                </span>
                <span className="volume-meta">{a.location}</span>
                {a.ending && <span className="volume-meta sc">Ended in {a.ending}</span>}
                <span className="volume-played">Last played {lastPlayed(a.lastPlayedAt)}</span>
              </a>
            </li>
          ))}
        </ol>
        {adventures?.length === 0 && (
          <p className="shelf-empty">The shelf is empty. Every legend starts with a blank volume.</p>
        )}
      </main>
    </div>
  );
}
