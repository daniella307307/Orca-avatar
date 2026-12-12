import { chmodSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ReminderRow, ReminderState } from '../reminders/model';

export interface DataHomeDeps {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly homedir: string;
}

/** `$XDG_DATA_HOME` when it is an absolute path (the spec says to ignore relative ones), else `~/.local/share`. */
export function dataHome({ env, homedir }: DataHomeDeps): string {
  const xdg = env['XDG_DATA_HOME'];
  return xdg && path.isAbsolute(xdg) ? xdg : path.join(homedir, '.local', 'share');
}

export const databasePath = (deps: DataHomeDeps): string => path.join(dataHome(deps), 'orca', 'orca.db');

/**
 * Schema history. Entry `i` upgrades version `i` to `i + 1`, and `PRAGMA user_version`
 * records where a file is. Append only: Phase 5 adds the conversation tables here.
 */
const MIGRATIONS: readonly string[] = [
  `CREATE TABLE kv (
     key TEXT PRIMARY KEY NOT NULL,
     value TEXT NOT NULL,
     updated_at INTEGER NOT NULL
   ) STRICT`,
  // 2: reminders main fires with every window closed (Phase 4c).
  `CREATE TABLE reminders (
     id TEXT PRIMARY KEY NOT NULL,
     text TEXT NOT NULL,
     due_at INTEGER NOT NULL,
     created_at INTEGER NOT NULL,
     fired_at INTEGER,
     state TEXT NOT NULL CHECK (state IN ('pending', 'fired', 'done'))
   ) STRICT;
   CREATE INDEX reminders_by_state_due ON reminders (state, due_at)`,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

/** String values by key. Every write is its own committed transaction. */
export interface Kv {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
  entries(): [string, string][];
}

/** Reminder rows. Main's scheduler decides every state change; this only stores rows. */
export interface ReminderTable {
  /** Inserts or replaces the row with this id. */
  put(row: ReminderRow): void;
  /**
   * Stores `row` over the stored one only if that one is still in state `from`, and says whether it did.
   * Another ORCA process on the same file may have moved it first (fired it, say), and then this does nothing.
   */
  update(row: ReminderRow, from: ReminderState): boolean;
  get(id: string): ReminderRow | null;
  remove(id: string): void;
  /** Pending rows, soonest first. */
  pending(): ReminderRow[];
  /** Drops fired and done rows that fired before `before`. */
  prune(before: number): void;
}

export interface Database {
  readonly kv: Kv;
  readonly reminders: ReminderTable;
  close(): void;
}

interface ReminderRecord {
  id: string;
  text: string;
  due_at: number;
  created_at: number;
  fired_at: number | null;
  state: ReminderState;
}

/** The table's CHECK constraint and STRICT types already hold every field to its type. */
const fromRecord = (r: ReminderRecord): ReminderRow => ({ id: r.id, text: r.text, dueAt: r.due_at, createdAt: r.created_at, firedAt: r.fired_at, state: r.state });

function migrate(db: DatabaseSync): void {
  const { user_version: current } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  if (current > SCHEMA_VERSION) {
    throw new Error(`orca.db is at schema ${current}, newer than this ORCA understands (${SCHEMA_VERSION}). Update ORCA.`);
  }
  for (let version = current; version < SCHEMA_VERSION; version++) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(MIGRATIONS[version] as string);
      db.exec(`PRAGMA user_version = ${version + 1}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
}

/**
 * Opens (creating if needed) the one SQLite file the main process owns.
 * `:memory:` gives a throwaway database. The file is readable by its owner only:
 * it holds the diary.
 */
export function openDatabase(file: string, clock: () => number = Date.now): Database {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(file);
  if (file !== ':memory:') chmodSync(file, 0o600);
  // A second process on the file (a source checkout next to the installed app) waits for a lock instead of failing.
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
  migrate(db);

  const get = db.prepare('SELECT value FROM kv WHERE key = ?');
  const set = db.prepare(
    'INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
  );
  const remove = db.prepare('DELETE FROM kv WHERE key = ?');
  const all = db.prepare('SELECT key, value FROM kv ORDER BY key');

  const putReminder = db.prepare(
    'INSERT OR REPLACE INTO reminders (id, text, due_at, created_at, fired_at, state) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const updateReminder = db.prepare('UPDATE reminders SET text = ?, due_at = ?, created_at = ?, fired_at = ?, state = ? WHERE id = ? AND state = ?');
  const getReminder = db.prepare('SELECT * FROM reminders WHERE id = ?');
  const removeReminder = db.prepare('DELETE FROM reminders WHERE id = ?');
  const pendingReminders = db.prepare("SELECT * FROM reminders WHERE state = 'pending' ORDER BY due_at, id");
  const pruneReminders = db.prepare("DELETE FROM reminders WHERE state != 'pending' AND fired_at < ?");

  return {
    kv: {
      get: (key) => (get.get(key) as { value: string } | undefined)?.value ?? null,
      set: (key, value) => void set.run(key, value, clock()),
      remove: (key) => void remove.run(key),
      entries: () => (all.all() as { key: string; value: string }[]).map((r) => [r.key, r.value]),
    },
    reminders: {
      put: (r) => void putReminder.run(r.id, r.text, r.dueAt, r.createdAt, r.firedAt, r.state),
      update: (r, from) => Number(updateReminder.run(r.text, r.dueAt, r.createdAt, r.firedAt, r.state, r.id, from).changes) === 1,
      get: (id) => {
        const found = getReminder.get(id) as ReminderRecord | undefined;
        return found ? fromRecord(found) : null;
      },
      remove: (id) => void removeReminder.run(id),
      pending: () => (pendingReminders.all() as unknown as ReminderRecord[]).map(fromRecord),
      prune: (before) => void pruneReminders.run(before),
    },
    close: () => db.close(),
  };
}
