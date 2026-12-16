import { chmodSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { ConversationRow, ConversationTable, MessageRow, StoredRole } from '../assistant/history';
import type { Memory, MemoryKind } from '../../../src/context/memory';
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

const closeAllButTheLastActive =
  'UPDATE conversations SET closed_at = last_at WHERE rowid != (SELECT rowid FROM conversations ORDER BY last_at DESC, rowid DESC LIMIT 1)';
const makeTheLastActiveStartedLast = 'UPDATE conversations SET rowid = (SELECT MAX(rowid) FROM conversations) + 1 WHERE closed_at IS NULL';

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
  // 3: conversations with her (Phase 5a). `content` is the message exactly as replayed to the API.
  `CREATE TABLE conversations (
     id TEXT PRIMARY KEY NOT NULL,
     started_at INTEGER NOT NULL,
     last_at INTEGER NOT NULL,
     persona_version TEXT NOT NULL,
     prefix_hash TEXT NOT NULL,
     model TEXT NOT NULL
   ) STRICT;
   CREATE INDEX conversations_by_last ON conversations (last_at);
   CREATE TABLE turns (
     id INTEGER PRIMARY KEY,
     conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
     started_at INTEGER NOT NULL,
     first_text_ms INTEGER,
     total_ms INTEGER NOT NULL,
     requests INTEGER NOT NULL,
     input_tokens INTEGER NOT NULL,
     cache_read_tokens INTEGER NOT NULL,
     cache_write_tokens INTEGER NOT NULL,
     output_tokens INTEGER NOT NULL,
     outcome TEXT NOT NULL
   ) STRICT;
   CREATE INDEX turns_by_conversation ON turns (conversation_id);
   CREATE TABLE messages (
     id INTEGER PRIMARY KEY,
     conversation_id TEXT NOT NULL REFERENCES conversations (id) ON DELETE CASCADE,
     turn_id INTEGER NOT NULL REFERENCES turns (id) ON DELETE CASCADE,
     role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
     content TEXT NOT NULL,
     display TEXT,
     usage TEXT,
     created_at INTEGER NOT NULL
   ) STRICT;
   CREATE INDEX messages_by_conversation ON messages (conversation_id, id)`,
  // 4: AUTOINCREMENT, so an id is never reused and an old Undo can never reach another memory.
  `CREATE TABLE memories (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     text TEXT NOT NULL,
     kind TEXT NOT NULL CHECK (kind IN ('fact', 'preference', 'mood')),
     created_at INTEGER NOT NULL,
     updated_at INTEGER NOT NULL
   ) STRICT`,
  `ALTER TABLE conversations ADD COLUMN closed_at INTEGER;
   ${closeAllButTheLastActive};
   ${makeTheLastActiveStartedLast};
   CREATE UNIQUE INDEX conversations_open ON conversations ((closed_at IS NULL)) WHERE closed_at IS NULL`,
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

export interface MemoryTable {
  list(): Memory[];
  count(): number;
  add(text: string, kind: MemoryKind, at: number): number;
  get(id: number): Memory | null;
  edit(id: number, text: string, at: number): boolean;
  remove(id: number): boolean;
  removeAll(): void;
}

export interface Database {
  readonly kv: Kv;
  readonly reminders: ReminderTable;
  readonly conversations: ConversationTable;
  readonly memories: MemoryTable;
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

interface MemoryRecord {
  id: number;
  text: string;
  kind: MemoryKind;
  created_at: number;
  updated_at: number;
}

const fromMemory = (r: MemoryRecord): Memory => ({ id: r.id, text: r.text, kind: r.kind, createdAt: r.created_at, updatedAt: r.updated_at });

interface ConversationRecord {
  id: string;
  started_at: number;
  last_at: number;
  persona_version: string;
  prefix_hash: string;
  model: string;
  closed_at: number | null;
}

/** The table's CHECK constraint and STRICT types already hold every field to its type. */
const fromRecord = (r: ReminderRecord): ReminderRow => ({ id: r.id, text: r.text, dueAt: r.due_at, createdAt: r.created_at, firedAt: r.fired_at, state: r.state });

const fromConversation = (r: ConversationRecord): ConversationRow => ({
  id: r.id,
  startedAt: r.started_at,
  lastAt: r.last_at,
  personaVersion: r.persona_version,
  prefixHash: r.prefix_hash,
  model: r.model,
  closedAt: r.closed_at,
});

/** Runs `work` in one transaction, rolled back if it throws. */
function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function migrate(db: DatabaseSync): void {
  const { user_version: current } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  if (current > SCHEMA_VERSION) {
    throw new Error(`orca.db is at schema ${current}, newer than this ORCA understands (${SCHEMA_VERSION}). Update ORCA.`);
  }
  for (let version = current; version < SCHEMA_VERSION; version++) {
    inTransaction(db, () => {
      db.exec(MIGRATIONS[version] as string);
      db.exec(`PRAGMA user_version = ${version + 1}`);
    });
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
  // secure_delete: a deleted conversation's text is overwritten in the file, not left in free pages.
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;');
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

  const latestConversation = db.prepare('SELECT * FROM conversations ORDER BY closed_at IS NULL DESC, rowid DESC LIMIT 1');
  const closeOpenConversations = db.prepare('UPDATE conversations SET closed_at = ? WHERE closed_at IS NULL');
  const insertConversation = db.prepare('INSERT INTO conversations (id, started_at, last_at, persona_version, prefix_hash, model) VALUES (?, ?, ?, ?, ?, ?)');
  const closeConversation = db.prepare('UPDATE conversations SET closed_at = ? WHERE id = ? AND closed_at IS NULL');
  const conversationExists = db.prepare('SELECT 1 FROM conversations WHERE id = ?');
  const conversationMessages = db.prepare('SELECT id, role, content, display FROM messages WHERE conversation_id = ? ORDER BY id');
  const insertTurn = db.prepare(
    `INSERT INTO turns (conversation_id, started_at, first_text_ms, total_ms, requests, input_tokens, cache_read_tokens, cache_write_tokens, output_tokens, outcome)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertMessage = db.prepare('INSERT INTO messages (conversation_id, turn_id, role, content, display, usage, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const touchConversation = db.prepare('UPDATE conversations SET last_at = ? WHERE id = ?');
  const deleteConversationsBefore = db.prepare('DELETE FROM conversations WHERE last_at < ?');
  const deleteConversations = db.prepare('DELETE FROM conversations');
  const listMemories = db.prepare('SELECT * FROM memories ORDER BY id');
  const countMemories = db.prepare('SELECT COUNT(*) AS n FROM memories');
  const insertMemory = db.prepare('INSERT INTO memories (text, kind, created_at, updated_at) VALUES (?, ?, ?, ?)');
  const getMemory = db.prepare('SELECT * FROM memories WHERE id = ?');
  const editMemory = db.prepare('UPDATE memories SET text = ?, updated_at = ? WHERE id = ?');
  const deleteMemory = db.prepare('DELETE FROM memories WHERE id = ?');
  const deleteMemories = db.prepare('DELETE FROM memories');
  /** Deleted pages can sit in the write-ahead log until a checkpoint; this moves them into the file, where secure_delete zeroed them. */
  const checkpoint = () => db.exec('PRAGMA wal_checkpoint(TRUNCATE)');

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
    conversations: {
      latest: () => {
        const found = latestConversation.get() as ConversationRecord | undefined;
        return found ? fromConversation(found) : null;
      },
      start: (c) =>
        inTransaction(db, () => {
          closeOpenConversations.run(c.startedAt);
          insertConversation.run(c.id, c.startedAt, c.lastAt, c.personaVersion, c.prefixHash, c.model);
        }),
      close: (id, at) => void closeConversation.run(at, id),
      exists: (id) => conversationExists.get(id) !== undefined,
      messages: (id) =>
        (conversationMessages.all(id) as unknown as { id: number; role: StoredRole; content: string; display: string | null }[]).map(
          (r): MessageRow => ({ id: r.id, role: r.role, content: r.content, display: r.display }),
        ),
      commitTurn: (conversationId, stats, messages, endedAt) =>
        inTransaction(db, () => {
          const { usage: u } = stats;
          const turn = insertTurn.run(conversationId, stats.startedAt, stats.firstTextMs, stats.totalMs, stats.requests, u.input, u.cacheRead, u.cacheWrite, u.output, stats.outcome);
          for (const m of messages) insertMessage.run(conversationId, turn.lastInsertRowid, m.role, m.content, m.display, m.usage, endedAt);
          touchConversation.run(endedAt, conversationId);
        }),
      deleteBefore: (cutoff) => {
        const { changes } = deleteConversationsBefore.run(cutoff);
        if (changes > 0) checkpoint();
        return Number(changes);
      },
      deleteAll: () => {
        deleteConversations.run();
        checkpoint();
      },
    },
    memories: {
      list: () => (listMemories.all() as unknown as MemoryRecord[]).map(fromMemory),
      count: () => (countMemories.get() as { n: number }).n,
      add: (text, kind, at) => Number(insertMemory.run(text, kind, at, at).lastInsertRowid),
      get: (id) => {
        const found = getMemory.get(id) as MemoryRecord | undefined;
        return found ? fromMemory(found) : null;
      },
      edit: (id, text, at) => {
        const changed = Number(editMemory.run(text, at, id).changes) === 1;
        if (changed) checkpoint();
        return changed;
      },
      remove: (id) => {
        const removed = Number(deleteMemory.run(id).changes) === 1;
        if (removed) checkpoint();
        return removed;
      },
      removeAll: () => {
        deleteMemories.run();
        checkpoint();
      },
    },
    close: () => db.close(),
  };
}
