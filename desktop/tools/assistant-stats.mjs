#!/usr/bin/env node
// Per-turn timings and token use of her conversations, read from ORCA's database. Read-only: it never
// changes the file, and it prints no message text.
//   npm run assistant:stats [-- --db=/path/to/orca.db]
// Without --db it reads $XDG_DATA_HOME/orca/orca.db (or ~/.local/share/orca/orca.db), as the app does.
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const dataHome = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
const file = arg('db') ?? path.join(dataHome, 'orca', 'orca.db');

if (!existsSync(file)) {
  console.log(`No ORCA database at ${file}.`);
  process.exit(0);
}

const db = new DatabaseSync(file, { readOnly: true });
const version = db.prepare('PRAGMA user_version').get().user_version;
if (version < 3) {
  console.log(`${file} is at schema ${version}; conversations arrive with schema 3.`);
  process.exit(0);
}

const turns = db
  .prepare(
    `SELECT t.conversation_id, t.started_at, t.first_text_ms, t.total_ms, t.requests, t.input_tokens, t.cache_read_tokens,
            t.cache_write_tokens, t.output_tokens, t.outcome, c.model, c.persona_version
       FROM turns t JOIN conversations c ON c.id = t.conversation_id
      ORDER BY t.started_at, t.id`,
  )
  .all();
const conversations = db.prepare('SELECT COUNT(*) AS n FROM conversations').get().n;
const messages = db.prepare('SELECT COUNT(*) AS n FROM messages').get().n;
db.close();

console.log(`${file}: ${conversations} conversation(s), ${messages} message(s), ${turns.length} turn(s).`);
if (turns.length === 0) process.exit(0);

/** The share of the prompt read from the cache: cache reads over everything the request sent. */
const cacheShare = (t) => {
  const prompt = t.input_tokens + t.cache_read_tokens + t.cache_write_tokens;
  return prompt === 0 ? null : t.cache_read_tokens / prompt;
};
const pct = (x) => (x === null ? '-' : `${Math.round(x * 100)}%`);
const ms = (x) => (x === null ? '-' : `${x}`);
const time = (at) => new Date(at).toLocaleString(undefined, { dateStyle: 'short', timeStyle: 'medium' });

const rows = turns.map((t) => ({
  started: time(t.started_at),
  chat: t.conversation_id.slice(0, 8),
  model: t.model,
  req: t.requests,
  'ttft ms': ms(t.first_text_ms),
  'total ms': t.total_ms,
  input: t.input_tokens,
  'cache read': t.cache_read_tokens,
  'cache write': t.cache_write_tokens,
  output: t.output_tokens,
  'cached %': pct(cacheShare(t)),
  outcome: t.outcome,
}));
console.table(rows);

const median = (values) => {
  const sorted = values.filter((v) => v !== null).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};
const sum = (key) => turns.reduce((total, t) => total + t[key], 0);
// A conversation's first turn writes the cache; later turns are the ones that can read it.
const seen = new Set();
const later = turns.filter((t) => (seen.has(t.conversation_id) ? true : (seen.add(t.conversation_id), false)));
const share = (list) => {
  const read = list.reduce((n, t) => n + t.cache_read_tokens, 0);
  const prompt = list.reduce((n, t) => n + t.input_tokens + t.cache_read_tokens + t.cache_write_tokens, 0);
  return prompt === 0 ? null : read / prompt;
};

console.log(`Median time to first text: ${ms(median(turns.map((t) => t.first_text_ms)))} ms; median turn: ${ms(median(turns.map((t) => t.total_ms)))} ms.`);
console.log(
  `Tokens: ${sum('input_tokens')} input, ${sum('cache_read_tokens')} cache read, ${sum('cache_write_tokens')} cache write, ${sum('output_tokens')} output.`,
);
console.log(`Prompt read from cache: ${pct(share(turns))} overall, ${pct(share(later))} on turns after a conversation's first.`);
const outcomes = Object.entries(Object.groupBy(turns, (t) => t.outcome)).map(([o, list]) => `${o} ${list.length}`);
console.log(`Outcomes: ${outcomes.join(', ')}.`);
