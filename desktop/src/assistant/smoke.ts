/**
 * The real-API smoke test: two short turns against Claude, printing time to first text and cache use.
 * It bills the account it runs on, so it runs only by hand (`npm run assistant:smoke`), with credentials
 * the SDK finds by itself: ANTHROPIC_API_KEY, or an `ant auth login` profile. It never reads ORCA's
 * saved key and never touches ORCA's database: everything lives in memory and is gone at exit.
 */
import Anthropic from '@anthropic-ai/sdk';
import { loadConfig } from '@anthropic-ai/sdk/lib/credentials';
import { NO_MODE } from '../../../src/context/model';
import { BUILTIN_ITEMS } from '../../../src/wardrobe/builtins';
import type { ChatEvent } from '../../../src/platform/contract';
import { createReminders } from '../reminders/scheduler';
import { openDatabase } from '../state/db';
import { clientStream, createClaudeProvider, DEFAULT_MODEL } from './claude';
import { createDreamsEditor } from './dreams';
import { createEngine } from './engine';
import type { TurnStats } from './history';
import { frozenPrefix, PERSONA } from './prompt';
import { createWardrobeEditor } from './wardrobe';

const TURNS = ['Hi! In one short sentence, who are you?', 'What day is it for me today? One short sentence.'];

async function main(): Promise<number> {
  const env = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'].some((name) => process.env[name]?.trim());
  if (!env && (await loadConfig()) === null) {
    console.log('No credentials: set ANTHROPIC_API_KEY or run `ant auth login`. Nothing was sent.');
    return 1;
  }
  const model = process.env['ORCA_SMOKE_MODEL'] || DEFAULT_MODEL;
  const db = openDatabase(':memory:');
  const reminders = createReminders({ table: db.reminders, fire: () => {}, changed: () => {} });
  let dreams: string | null = null;
  const settled: Extract<ChatEvent, { type: 'settled' }>[] = [];
  const turns: TurnStats[] = [];
  // `error`: a replayed thinking block whose prefix changed fails the run instead of being dropped.
  const provider = createClaudeProvider({ model, stream: clientStream(new Anthropic()), mismatch: 'error' });
  const engine = createEngine({
    // The engine's own store, with each turn's stats copied out as it is stored.
    table: {
      ...db.conversations,
      commitTurn: (id, stats, messages, endedAt) => {
        turns.push(stats);
        db.conversations.commitTurn(id, stats, messages, endedAt);
      },
    },
    prefix: frozenPrefix(PERSONA),
    model: () => model,
    provider: () => provider,
    names: () => ({ twin: 'Muse', person: null }),
    notes: () => ({ mode: null, app: null, focus: null, guessMood: true, memory: { paused: false, revision: 0, items: [] } }),
    tools: {
      reminders,
      dreams: createDreamsEditor({ read: () => dreams, write: (v) => (dreams = v), celebrate: () => {}, newId: () => crypto.randomUUID(), clock: Date.now }),
      wardrobe: createWardrobeEditor({ items: BUILTIN_ITEMS, read: () => null, write: () => {} }),
      openWorld: (route) => console.log(`(she asked to open ${route})`),
      context: { setMode: (mode) => ({ ok: true, state: mode === null ? NO_MODE : { mode, since: Date.now() } }) },
      focus: { start: () => undefined, end: () => ({ ended: false }) },
      memory: { remember: () => ({ ok: false, error: 'paused' }), forget: () => ({ ok: false, error: 'not-found' }) },
    },
    retentionDays: () => 30,
    emit: (event) => {
      if (event.type === 'settled') settled.push(event);
    },
  });

  console.log(`Model ${model}, persona v${PERSONA.version}.`);
  for (const text of TURNS) {
    engine.send(text, { spoken: false, from: 'companion' });
    await engine.idle();
    const last = settled.at(-1);
    const reply = last?.view?.entries.at(-1);
    console.log(`\nYou: ${text}\nHer: ${reply?.kind === 'reply' ? reply.text : '(no reply)'}${last?.problem ? ` [${last.problem}]` : ''}`);
  }

  console.log('');
  for (const [i, { usage: t, ...turn }] of turns.entries()) {
    const prompt = t.input + t.cacheRead + t.cacheWrite;
    console.log(
      `Turn ${i + 1}: first text ${turn.firstTextMs ?? '-'} ms, total ${turn.totalMs} ms, ${turn.requests} request(s); ` +
        `input ${t.input}, cache read ${t.cacheRead}, cache write ${t.cacheWrite}, output ${t.output}; ` +
        `${prompt ? Math.round((t.cacheRead / prompt) * 100) : 0}% of the prompt from cache; ${turn.outcome}.`,
    );
  }
  const second = turns[1];
  const ok = settled.every((s) => s.problem === null) && second !== undefined && second.usage.cacheRead > 0;
  console.log(ok ? '\nSmoke passed: both turns answered, and the second read the cache.' : '\nSmoke FAILED: see above.');
  reminders.stop();
  db.close();
  return ok ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error('Smoke crashed:', error instanceof Error ? error.name : error);
    process.exit(1);
  },
);
