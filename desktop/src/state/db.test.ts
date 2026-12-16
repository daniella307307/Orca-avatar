// @vitest-environment node
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Worker } from 'node:worker_threads';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { databasePath, dataHome, openDatabase, SCHEMA_VERSION } from './db';

let temp: string;
beforeEach(() => {
  temp = mkdtempSync(path.join(os.tmpdir(), 'orca-db-'));
});
afterEach(() => rmSync(temp, { recursive: true, force: true }));

const userVersion = (file: string): number => {
  const raw = new DatabaseSync(file, { readOnly: true });
  const { user_version } = raw.prepare('PRAGMA user_version').get() as { user_version: number };
  raw.close();
  return user_version;
};

describe('where the database lives', () => {
  it('uses an absolute XDG_DATA_HOME and ignores a relative one', () => {
    expect(dataHome({ env: { XDG_DATA_HOME: '/data' }, homedir: '/home/me' })).toBe('/data');
    expect(dataHome({ env: { XDG_DATA_HOME: 'relative' }, homedir: '/home/me' })).toBe('/home/me/.local/share');
    expect(databasePath({ env: {}, homedir: '/home/me' })).toBe('/home/me/.local/share/orca/orca.db');
  });
});

/** Another connection, in its own thread, that holds the write lock for `holdMs`, as a second ORCA process would. */
function holdWriteLock(file: string, holdMs: number): Promise<{ released: Promise<void> }> {
  const worker = new Worker(
    `const { parentPort, workerData } = require('node:worker_threads');
     const { DatabaseSync } = require('node:sqlite');
     const db = new DatabaseSync(workerData.file);
     db.exec('BEGIN IMMEDIATE');
     db.exec("INSERT INTO kv (key, value, updated_at) VALUES ('orca.other.v1', 'theirs', 0)");
     parentPort.postMessage('locked');
     Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, workerData.holdMs);
     db.exec('COMMIT');
     db.close();`,
    { eval: true, workerData: { file, holdMs } },
  );
  const released = new Promise<void>((resolve, reject) => {
    worker.once('exit', () => resolve());
    worker.once('error', reject);
  });
  return new Promise((resolve, reject) => {
    worker.once('message', () => resolve({ released }));
    worker.once('error', reject);
  });
}

describe('two processes on one file', () => {
  it('a write waits for another connection’s lock instead of failing at once', async () => {
    const file = path.join(temp, 'orca.db');
    const db = openDatabase(file);
    const { released } = await holdWriteLock(file, 300);
    expect(() => db.kv.set('orca.me.v1', 'mine')).not.toThrow();
    await released;
    expect(db.kv.get('orca.me.v1')).toBe('mine');
    expect(db.kv.get('orca.other.v1')).toBe('theirs');
    db.close();
  });
});

describe('kv store', () => {
  it('sets, reads, overwrites and removes values', () => {
    const db = openDatabase(path.join(temp, 'orca', 'orca.db'));
    expect(db.kv.get('orca.me.v1')).toBeNull();
    db.kv.set('orca.me.v1', '{"a":1}');
    db.kv.set('orca.me.v1', '{"a":2}');
    db.kv.set('shell.x', 'y');
    expect(db.kv.get('orca.me.v1')).toBe('{"a":2}');
    expect(db.kv.entries()).toEqual([['orca.me.v1', '{"a":2}'], ['shell.x', 'y']]);
    db.kv.remove('orca.me.v1');
    db.kv.remove('never.there');
    expect(db.kv.get('orca.me.v1')).toBeNull();
    db.close();
  });

  it('keeps values across a reopen, in a file only its owner can read', () => {
    const file = path.join(temp, 'nested', 'orca.db');
    const first = openDatabase(file);
    first.kv.set('orca.diary.v1', 'dear diary');
    first.close();
    expect(statSync(file).mode & 0o777).toBe(0o600);
    const second = openDatabase(file);
    expect(second.kv.get('orca.diary.v1')).toBe('dear diary');
    second.close();
  });

  it('records the schema version and upgrades an empty file to it', () => {
    const file = path.join(temp, 'orca.db');
    new DatabaseSync(file).close();
    expect(userVersion(file)).toBe(0);
    openDatabase(file).close();
    expect(userVersion(file)).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(1);
  });

  it('refuses a file written by a newer ORCA instead of guessing at its tables', () => {
    const file = path.join(temp, 'orca.db');
    const raw = new DatabaseSync(file);
    raw.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    raw.close();
    expect(() => openDatabase(file)).toThrow(/newer than this ORCA/);
  });
});

describe('reminders table', () => {
  const row = (id: string, dueAt: number, state: 'pending' | 'fired' | 'done' = 'pending', firedAt: number | null = null) => ({ id, text: `text ${id}`, dueAt, createdAt: 1, firedAt, state });

  it('upgrades a version 1 file in place, keeping its values', () => {
    const file = path.join(temp, 'orca.db');
    const raw = new DatabaseSync(file);
    raw.exec('CREATE TABLE kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL, updated_at INTEGER NOT NULL) STRICT; PRAGMA user_version = 1;');
    raw.prepare('INSERT INTO kv VALUES (?, ?, ?)').run('orca.me.v1', 'kept', 1);
    raw.close();
    const db = openDatabase(file);
    expect(db.kv.get('orca.me.v1')).toBe('kept');
    db.reminders.put(row('a', 10));
    expect(db.reminders.get('a')).toEqual(row('a', 10));
    db.close();
    expect(userVersion(file)).toBe(SCHEMA_VERSION);
  });

  it('lists pending rows soonest first, replaces by id, and removes', () => {
    const db = openDatabase(':memory:');
    db.reminders.put(row('late', 300));
    db.reminders.put(row('soon', 100));
    db.reminders.put(row('shown', 50, 'fired', 50));
    expect(db.reminders.pending().map((r) => r.id)).toEqual(['soon', 'late']);
    db.reminders.put({ ...row('soon', 100), state: 'fired', firedAt: 120 });
    expect(db.reminders.pending().map((r) => r.id)).toEqual(['late']);
    expect(db.reminders.get('soon')).toMatchObject({ state: 'fired', firedAt: 120 });
    db.reminders.remove('late');
    db.reminders.remove('never-there');
    expect(db.reminders.pending()).toEqual([]);
    expect(db.reminders.get('late')).toBeNull();
    db.close();
  });

  it('prunes fired and done rows older than the cutoff, never pending ones', () => {
    const db = openDatabase(':memory:');
    db.reminders.put(row('old-fired', 10, 'fired', 10));
    db.reminders.put(row('old-done', 10, 'done', 10));
    db.reminders.put(row('new-fired', 500, 'fired', 500));
    db.reminders.put(row('snoozed', 900, 'pending', 10));
    db.reminders.prune(100);
    expect(['old-fired', 'old-done', 'new-fired', 'snoozed'].map((id) => db.reminders.get(id)?.id ?? null)).toEqual([null, null, 'new-fired', 'snoozed']);
    db.close();
  });

  it('rejects a state the scheduler does not know', () => {
    const db = openDatabase(':memory:');
    expect(() => db.reminders.put({ ...row('x', 1), state: 'lost' as 'done' })).toThrow(/CHECK constraint/);
    db.close();
  });
});

describe('conversations', () => {
  const conversation = (id: string, at: number) => ({ id, startedAt: at, lastAt: at, personaVersion: '1', prefixHash: 'abc', model: 'claude-opus-5-5', closedAt: null });
  const stats = (startedAt: number) => ({ startedAt, firstTextMs: 900, totalMs: 1500, requests: 1, usage: { input: 10, cacheRead: 2000, cacheWrite: 30, output: 40 }, outcome: 'done' as const });
  const said = (role: 'user' | 'assistant' | 'system', text: string) => ({
    role,
    content: JSON.stringify({ role, content: text }),
    display: role === 'system' ? null : JSON.stringify([{ kind: role === 'user' ? 'user' : 'reply', text }]),
    usage: role === 'assistant' ? '{"output_tokens":40}' : null,
  });

  it('upgrades a version 2 file in place, keeping its values and reminders', () => {
    const file = path.join(temp, 'orca.db');
    const raw = new DatabaseSync(file);
    raw.exec(`CREATE TABLE kv (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL, updated_at INTEGER NOT NULL) STRICT;
      CREATE TABLE reminders (id TEXT PRIMARY KEY NOT NULL, text TEXT NOT NULL, due_at INTEGER NOT NULL, created_at INTEGER NOT NULL, fired_at INTEGER,
        state TEXT NOT NULL CHECK (state IN ('pending', 'fired', 'done'))) STRICT;
      PRAGMA user_version = 2;`);
    raw.prepare('INSERT INTO kv VALUES (?, ?, ?)').run('orca.me.v1', 'kept', 1);
    raw.prepare("INSERT INTO reminders VALUES ('r', 'stretch', 5, 1, NULL, 'pending')").run();
    raw.close();
    const db = openDatabase(file);
    expect(db.kv.get('orca.me.v1')).toBe('kept');
    expect(db.reminders.pending().map((r) => r.text)).toEqual(['stretch']);
    expect(db.conversations.latest()).toBeNull();
    db.close();
    expect(userVersion(file)).toBe(SCHEMA_VERSION);
  });

  it('stores a turn’s messages in order with its stats, and moves the conversation’s last time', () => {
    const file = path.join(temp, 'orca.db');
    const db = openDatabase(file);
    db.conversations.start(conversation('c1', 100));
    db.conversations.commitTurn('c1', stats(100), [said('user', 'hi'), said('system', 'context'), said('assistant', 'hello')], 160);
    db.close();

    const again = openDatabase(file);
    expect(again.conversations.latest()).toEqual({ ...conversation('c1', 100), lastAt: 160 });
    expect(again.conversations.messages('c1').map((m) => [m.role, JSON.parse(m.content).content])).toEqual([
      ['user', 'hi'],
      ['system', 'context'],
      ['assistant', 'hello'],
    ]);
    again.close();
    const raw = new DatabaseSync(file, { readOnly: true });
    expect(raw.prepare('SELECT first_text_ms, total_ms, requests, cache_read_tokens, outcome FROM turns').all()).toEqual([
      { first_text_ms: 900, total_ms: 1500, requests: 1, cache_read_tokens: 2000, outcome: 'done' },
    ]);
    expect(raw.prepare("SELECT usage FROM messages WHERE role = 'assistant'").get()).toEqual({ usage: '{"output_tokens":40}' });
    raw.close();
  });

  it('keeps a turn whole: a message that cannot be stored rolls the turn back', () => {
    const db = openDatabase(':memory:');
    db.conversations.start(conversation('c1', 100));
    expect(() => db.conversations.commitTurn('c1', stats(100), [said('user', 'hi'), { ...said('user', 'x'), role: 'tool' as 'user' }], 200)).toThrow(/CHECK constraint/);
    expect(db.conversations.messages('c1')).toEqual([]);
    expect(db.conversations.latest()?.lastAt).toBe(100);
    db.close();
  });

  it('keeps at most one conversation open: starting one closes the rest, and the file refuses a second', () => {
    const file = path.join(temp, 'orca.db');
    const db = openDatabase(file);
    db.conversations.start(conversation('first', 500));
    db.conversations.start(conversation('second', 100));
    db.close();
    const raw = new DatabaseSync(file);
    expect(raw.prepare('SELECT id, closed_at FROM conversations ORDER BY id').all()).toEqual([
      { id: 'first', closed_at: 100 },
      { id: 'second', closed_at: null },
    ]);
    expect(() =>
      raw.prepare("INSERT INTO conversations (id, started_at, last_at, persona_version, prefix_hash, model) VALUES ('third', 1, 1, '1', 'abc', 'claude-opus-5-5')").run(),
    ).toThrow(/UNIQUE constraint/);
    raw.close();
  });

  it('shows the open conversation, else the one started last, whatever their times say', () => {
    const db = openDatabase(':memory:');
    db.conversations.start(conversation('old', 500));
    db.conversations.start(conversation('new', 100));
    db.conversations.commitTurn('old', stats(900), [said('user', 'late')], 900);
    expect(db.conversations.latest()?.id).toBe('new');
    db.conversations.close('new', 200);
    expect(db.conversations.latest()).toMatchObject({ id: 'new', closedAt: 200 });
    db.close();
  });

  it('deletes whole conversations before a cutoff, with their messages and turns', () => {
    const file = path.join(temp, 'orca.db');
    const db = openDatabase(file);
    db.conversations.start(conversation('old', 100));
    db.conversations.commitTurn('old', stats(100), [said('user', 'old words')], 150);
    db.conversations.start(conversation('live', 500));
    db.conversations.commitTurn('live', stats(500), [said('user', 'new words')], 550);
    expect(db.conversations.deleteBefore(200)).toBe(1);
    expect(db.conversations.exists('old')).toBe(false);
    expect(db.conversations.messages('live')).toHaveLength(1);
    db.close();
    const raw = new DatabaseSync(file, { readOnly: true });
    expect(raw.prepare('SELECT conversation_id FROM messages').all()).toEqual([{ conversation_id: 'live' }]);
    expect(raw.prepare('SELECT conversation_id FROM turns').all()).toEqual([{ conversation_id: 'live' }]);
    raw.close();
  });

  it('deletes everything, and the words are gone from the files on disk', () => {
    const dir = path.join(temp, 'orca');
    const file = path.join(dir, 'orca.db');
    const secret = 'my-unmistakable-diary-word';
    const writer = openDatabase(file);
    writer.conversations.start(conversation('c1', 100));
    writer.conversations.commitTurn('c1', stats(100), [said('user', secret.repeat(40))], 150);
    // Closing checkpoints the log, so the words are in the database file itself before the delete.
    writer.close();
    expect(readFileSync(file).includes(secret)).toBe(true);
    const db = openDatabase(file);
    db.conversations.deleteAll();
    expect(db.conversations.latest()).toBeNull();
    db.close();
    for (const name of readdirSync(dir)) expect(readFileSync(path.join(dir, name)).includes(secret)).toBe(false);
  });

  it('upgrades a version 3 file, keeping its conversations', () => {
    const file = path.join(temp, 'orca.db');
    const old = openDatabase(file);
    old.conversations.start(conversation('c1', 100));
    old.close();
    const raw = new DatabaseSync(file);
    raw.exec('DROP TABLE memories; DROP INDEX IF EXISTS conversations_open; ALTER TABLE conversations DROP COLUMN closed_at; PRAGMA user_version = 3;');
    raw.close();
    const db = openDatabase(file);
    expect(db.conversations.exists('c1')).toBe(true);
    expect(db.memories.list()).toEqual([]);
    db.close();
    expect(userVersion(file)).toBe(SCHEMA_VERSION);
  });

  it('upgrades a version 4 file to schema 5, keeping its conversation open', () => {
    const file = path.join(temp, 'orca.db');
    const old = openDatabase(file);
    old.conversations.start(conversation('c1', 100));
    old.close();
    const raw = new DatabaseSync(file);
    raw.exec('DROP INDEX IF EXISTS conversations_open; ALTER TABLE conversations DROP COLUMN closed_at; PRAGMA user_version = 4;');
    raw.close();
    const db = openDatabase(file);
    expect(db.conversations.latest()).toEqual(conversation('c1', 100));
    db.close();
    expect(userVersion(file)).toBe(5);
    expect(SCHEMA_VERSION).toBe(5);
  });

  it('upgrades a version 4 file with several conversations, leaving open only the one the old code continued', () => {
    const file = path.join(temp, 'orca.db');
    openDatabase(file).close();
    const raw = new DatabaseSync(file);
    raw.exec('DROP INDEX IF EXISTS conversations_open; ALTER TABLE conversations DROP COLUMN closed_at; PRAGMA user_version = 4;');
    const insert = raw.prepare("INSERT INTO conversations (id, started_at, last_at, persona_version, prefix_hash, model) VALUES (?, ?, ?, '1', 'abc', 'claude-opus-5-5')");
    insert.run('older', 100, 300);
    insert.run('continued', 400, 500);
    insert.run('started-after-the-clock-went-back', 50, 100);
    raw.close();
    const db = openDatabase(file);
    const reader = new DatabaseSync(file, { readOnly: true });
    expect(reader.prepare('SELECT id FROM conversations WHERE closed_at IS NULL').all()).toEqual([{ id: 'continued' }]);
    reader.close();
    expect(db.conversations.latest()?.id).toBe('continued');
    db.conversations.close('continued', 600);
    expect(db.conversations.latest()?.id).toBe('continued');
    db.close();
  });

  it('closes a conversation once, and it stays closed after a restart', () => {
    const file = path.join(temp, 'orca.db');
    const db = openDatabase(file);
    db.conversations.start(conversation('c1', 100));
    db.conversations.close('c1', 200);
    db.conversations.close('c1', 300);
    db.close();
    const again = openDatabase(file);
    expect(again.conversations.latest()).toEqual({ ...conversation('c1', 100), closedAt: 200 });
    again.close();
  });
});

describe('memories', () => {
  it('are stored with their kind and times, oldest first, and survive a restart', () => {
    const file = path.join(temp, 'orca.db');
    const db = openDatabase(file);
    const a = db.memories.add('Likes oat milk', 'preference', 10);
    const b = db.memories.add('Has a cat called Pixel', 'fact', 20);
    expect(db.memories.edit(a, 'Likes oat milk in coffee', 30)).toBe(true);
    db.close();
    const again = openDatabase(file);
    expect(again.memories.list()).toEqual([
      { id: a, text: 'Likes oat milk in coffee', kind: 'preference', createdAt: 10, updatedAt: 30 },
      { id: b, text: 'Has a cat called Pixel', kind: 'fact', createdAt: 20, updatedAt: 20 },
    ]);
    expect(again.memories.count()).toBe(2);
    again.close();
  });

  it('refuse a kind outside the three', () => {
    const db = openDatabase(':memory:');
    expect(() => db.memories.add('x', 'secret' as 'fact', 1)).toThrow(/CHECK constraint/);
    db.close();
  });

  it('never reuse an id, so an old Undo cannot reach a newer memory', () => {
    const db = openDatabase(':memory:');
    const first = db.memories.add('one', 'fact', 1);
    expect(db.memories.remove(first)).toBe(true);
    expect(db.memories.add('two', 'fact', 2)).toBeGreaterThan(first);
    expect(db.memories.remove(first)).toBe(false);
    db.close();
  });

  it('are gone from the files on disk once deleted, edited away or all forgotten', () => {
    const dir = path.join(temp, 'orca');
    const file = path.join(dir, 'orca.db');
    const words = ['deleted-unmistakable-phrase', 'edited-unmistakable-phrase', 'forgotten-unmistakable-phrase'];
    const writer = openDatabase(file);
    const gone = writer.memories.add(words[0]!.repeat(4), 'fact', 1);
    const edited = writer.memories.add(words[1]!.repeat(4), 'fact', 1);
    writer.memories.add(words[2]!.repeat(4), 'fact', 1);
    writer.close();
    expect(readFileSync(file).includes(words[0]!)).toBe(true);
    const db = openDatabase(file);
    db.memories.remove(gone);
    db.memories.edit(edited, 'something else entirely', 2);
    db.memories.removeAll();
    db.close();
    for (const name of readdirSync(dir)) for (const word of words) expect(readFileSync(path.join(dir, name)).includes(word)).toBe(false);
  });
});
