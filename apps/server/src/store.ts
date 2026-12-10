import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AdventureSkeleton, AdventureState } from '@dap/engine';
import type { LogEntry } from './api/schemas.ts';

export interface StoredAdventure {
  id: string;
  state: AdventureState;
  log: LogEntry[];
}

export interface LibraryEntry {
  id: string;
  state: AdventureState;
  lastPlayedAt: string;
}

// DatabaseSync creates a missing file but not a missing folder.
export function openDatabase(path: string): DatabaseSync {
  mkdirSync(dirname(path), { recursive: true });
  return new DatabaseSync(path);
}

export class AdventureStore {
  private readonly now: () => Date;

  constructor(
    private readonly db: DatabaseSync,
    { now = () => new Date() }: { now?: () => Date } = {},
  ) {
    this.now = now;
    db.exec(`
      CREATE TABLE IF NOT EXISTS adventures (
        id TEXT PRIMARY KEY,
        state TEXT NOT NULL,
        skeleton TEXT,
        last_played_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS log_entries (
        adventure_id TEXT NOT NULL REFERENCES adventures(id),
        seq INTEGER NOT NULL,
        entry TEXT NOT NULL,
        PRIMARY KEY (adventure_id, seq)
      );
    `);
  }

  get(id: string): StoredAdventure | undefined {
    const row = this.db.prepare('SELECT state FROM adventures WHERE id = ?').get(id) as { state: string } | undefined;
    if (!row) return undefined;
    const log = this.db
      .prepare('SELECT entry FROM log_entries WHERE adventure_id = ? ORDER BY seq')
      .all(id) as { entry: string }[];
    return { id, state: JSON.parse(row.state), log: log.map((r) => JSON.parse(r.entry)) };
  }

  list(): LibraryEntry[] {
    const rows = this.db
      .prepare('SELECT id, state, last_played_at FROM adventures ORDER BY last_played_at DESC, rowid DESC')
      .all() as { id: string; state: string; last_played_at: string }[];
    return rows.map((r) => ({ id: r.id, state: JSON.parse(r.state), lastPlayedAt: r.last_played_at }));
  }

  create({ id, state, log }: StoredAdventure, skeleton: AdventureSkeleton): void {
    this.transaction(() => {
      this.db
        .prepare('INSERT INTO adventures (id, state, skeleton, last_played_at) VALUES (?, ?, ?, ?)')
        .run(id, JSON.stringify(state), JSON.stringify(skeleton), this.now().toISOString());
      this.appendLog(id, 0, log);
    });
  }

  // One transaction, so a crash never leaves state and log disagreeing.
  recordPlayerAction(id: string, state: AdventureState, entries: LogEntry[]): void {
    this.transaction(() => {
      this.db
        .prepare('UPDATE adventures SET state = ?, last_played_at = ? WHERE id = ?')
        .run(JSON.stringify(state), this.now().toISOString(), id);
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
