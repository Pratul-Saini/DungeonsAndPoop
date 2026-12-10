import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { starterAdventure, type AdventureState } from '@dap/engine';
import type { LogEntry } from './api/schemas.ts';

export interface StoredAdventure {
  id: string;
  state: AdventureState;
  log: LogEntry[];
}

export const STARTER_ADVENTURE_ID = 'starter';

// DatabaseSync creates a missing file but not a missing folder.
export function openDatabase(path: string): DatabaseSync {
  mkdirSync(dirname(path), { recursive: true });
  return new DatabaseSync(path);
}

export class AdventureStore {
  constructor(private readonly db: DatabaseSync) {
    // skeleton stays NULL until Adventure Skeleton generation lands.
    db.exec(`
      CREATE TABLE IF NOT EXISTS adventures (
        id TEXT PRIMARY KEY,
        state TEXT NOT NULL,
        skeleton TEXT
      );
      CREATE TABLE IF NOT EXISTS log_entries (
        adventure_id TEXT NOT NULL REFERENCES adventures(id),
        seq INTEGER NOT NULL,
        entry TEXT NOT NULL,
        PRIMARY KEY (adventure_id, seq)
      );
    `);
    if (!this.get(STARTER_ADVENTURE_ID)) this.create(seedStarter());
  }

  get(id: string): StoredAdventure | undefined {
    const row = this.db.prepare('SELECT state FROM adventures WHERE id = ?').get(id) as { state: string } | undefined;
    if (!row) return undefined;
    const log = this.db
      .prepare('SELECT entry FROM log_entries WHERE adventure_id = ? ORDER BY seq')
      .all(id) as { entry: string }[];
    return { id, state: JSON.parse(row.state), log: log.map((r) => JSON.parse(r.entry)) };
  }

  create({ id, state, log }: StoredAdventure): void {
    this.transaction(() => {
      this.db.prepare('INSERT INTO adventures (id, state) VALUES (?, ?)').run(id, JSON.stringify(state));
      this.appendLog(id, 0, log);
    });
  }

  // One transaction, so a crash never leaves state and log disagreeing.
  recordPlayerAction(id: string, state: AdventureState, entries: LogEntry[]): void {
    this.transaction(() => {
      this.db.prepare('UPDATE adventures SET state = ? WHERE id = ?').run(JSON.stringify(state), id);
      const { next } = this.db
        .prepare('SELECT COUNT(*) AS next FROM log_entries WHERE adventure_id = ?')
        .get(id) as { next: number };
      this.appendLog(id, next, entries);
    });
  }

  private appendLog(id: string, from: number, entries: LogEntry[]): void {
    const insert = this.db.prepare('INSERT INTO log_entries (adventure_id, seq, entry) VALUES (?, ?, ?)');
    entries.forEach((entry, i) => insert.run(id, from + i, JSON.stringify(entry)));
  }

  private transaction(work: () => void): void {
    this.db.exec('BEGIN');
    try {
      work();
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }
}

function seedStarter(): StoredAdventure {
  const state = starterAdventure();
  return {
    id: STARTER_ADVENTURE_ID,
    state,
    log: [
      { kind: 'scene', title: 'The Toll at Dusk' },
      {
        kind: 'narration',
        text: `Fog rolls off the marsh as ${state.character.name} reaches ${state.location}. Somewhere beneath the water, a bell tolls that no one has rung in forty years.`,
      },
    ],
  };
}
