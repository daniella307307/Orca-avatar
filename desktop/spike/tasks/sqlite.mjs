// Measure 6: node:sqlite in Electron's main process.
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { report } from '../lib.mjs';

export async function run() {
  const file = path.join(mkdtempSync(path.join(os.tmpdir(), 'orca-sqlite-')), 'spike.db');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; CREATE TABLE memory (id INTEGER PRIMARY KEY, note TEXT NOT NULL);');
  const ins = db.prepare('INSERT INTO memory (note) VALUES (?)');
  const t0 = performance.now();
  db.exec('BEGIN');
  for (let i = 0; i < 10000; i++) ins.run(`note ${i}`);
  db.exec('COMMIT');
  const insertMs = performance.now() - t0;
  db.close();
  const re = new DatabaseSync(file, { readOnly: true });
  const count = re.prepare('SELECT count(*) AS n FROM memory').get().n;
  const version = re.prepare('SELECT sqlite_version() AS v').get().v;
  re.close();
  report('sqlite', { node: process.versions.node, electronAbi: process.versions.modules, sqliteVersion: version, rowsAfterReopen: count, insert10kMs: +insertMs.toFixed(1), fileBytes: statSync(file).size });
}
