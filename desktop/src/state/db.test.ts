// @vitest-environment node
import { mkdtempSync, rmSync, statSync } from 'node:fs';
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
    expect(userVersion(file)).toBe(2);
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
