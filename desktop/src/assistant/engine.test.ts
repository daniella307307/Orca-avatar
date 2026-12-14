// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type Anthropic from '@anthropic-ai/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatEvent, WorldRoute } from '../../../src/platform/contract';
import { createReminders, type Reminders } from '../reminders/scheduler';
import { openDatabase, type Database } from '../state/db';
import { createDreamsEditor } from './dreams';
import { createEngine, IDLE_GAP_MS, MAX_ROUNDS, type ConversationEngine } from './engine';
import type { ConversationTable } from './history';
import { frozenPrefix, PERSONA, type Prefix, type TurnMode } from './prompt';
import { ProviderError } from './provider';
import { createScriptedProvider, text, thinking, toolUse, type Script, type ScriptedProvider, type ScriptedReply } from './scripted';
import { localIso } from './time';

type Param = Anthropic.Beta.BetaMessageParam;
type Sent = { system: unknown; tools: unknown; messages: Param[] };

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const T0 = Date.UTC(2026, 11, 11, 9, 0, 0);

let temp: string;
let db: Database;
let now: number;
let reminders: Reminders;
let events: ChatEvent[];
let opened: WorldRoute[];
let model: string;
let prefix: Prefix;
let provider: ScriptedProvider | null;
let engine: ConversationEngine;

const reply = (...content: Anthropic.Beta.BetaContentBlockParam[]): ScriptedReply => ({ content, stopReason: 'end_turn' });
const usage = { input: 10, cacheRead: 2000, cacheWrite: 30, output: 40 };

/** A script that answers request i with step i, and fails the test past its end. */
const steps =
  (...list: (ScriptedReply | ProviderError)[]): Script =>
  (_request, i) =>
    list[i] ?? new ProviderError('failed', `no step ${i}`);

function boot(script: Script | null, table: ConversationTable = db.conversations): ConversationEngine {
  provider = script && createScriptedProvider(script);
  reminders = createReminders({ table: db.reminders, fire: () => {}, changed: () => {}, clock: () => now, newId: () => `r${++ids}` });
  let dreams: string | null = null;
  engine = createEngine({
    table,
    prefix,
    model: () => model,
    provider: () => provider,
    names: () => ({ twin: 'Muse', person: 'Ada' }),
    tools: {
      reminders,
      dreams: createDreamsEditor({ read: () => dreams, write: (v) => (dreams = v), celebrate: () => {}, newId: () => `d${++ids}`, clock: () => now }),
      openWorld: (route) => opened.push(route),
    },
    retentionDays: () => 30,
    emit: (event) => events.push(event),
    clock: () => now,
    newId: () => `c${++ids}`,
  });
  return engine;
}
/** Ids run on across restarts, like random ones would. */
let ids = 0;

/** A second, read-only connection, as `npm run assistant:stats` reads the file. */
function query(sql: string): Record<string, unknown>[] {
  const reader = new DatabaseSync(path.join(temp, 'orca.db'), { readOnly: true });
  try {
    return reader.prepare(sql).all() as Record<string, unknown>[];
  } finally {
    reader.close();
  }
}
const count = (table: string) => query(`SELECT COUNT(*) AS n FROM ${table}`)[0]!['n'];

const requests = (): Sent[] => (provider?.requests ?? []).map((r) => JSON.parse(r) as Sent);
const lastRequest = () => requests().at(-1)!;
const settled = () => events.filter((e): e is Extract<ChatEvent, { type: 'settled' }> => e.type === 'settled').at(-1)!;
const shown = () => engine.view().entries.map((e) => [e.kind, e.text]);

const TYPED: TurnMode = { spoken: false, from: 'companion' };

async function say(words: string) {
  expect(engine.send(words, TYPED)).toEqual({ ok: true });
  await engine.idle();
  return settled();
}

beforeEach(() => {
  temp = mkdtempSync(path.join(os.tmpdir(), 'orca-engine-'));
  ids = 0;
  db = openDatabase(path.join(temp, 'orca.db'));
  now = T0;
  events = [];
  opened = [];
  model = 'claude-opus-5-5';
  prefix = frozenPrefix(PERSONA);
});
afterEach(() => {
  reminders.stop();
  db.close();
  rmSync(temp, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('a plain turn', () => {
  it('sends the prefix, their message and the context note, and stores her reply', async () => {
    boot(steps({ ...reply(thinking(0), text('Hello Ada!')), usage }));
    const done = await say('  Hi there  ');
    expect(done).toMatchObject({ problem: null, returned: null, view: { turn: null } });
    expect(shown()).toEqual([
      ['user', 'Hi there'],
      ['reply', 'Hello Ada!'],
    ]);
    const sent = lastRequest();
    expect(sent.system).toEqual(prefix.system);
    expect(sent.tools).toEqual(prefix.tools);
    expect(sent.messages).toEqual([
      { role: 'user', content: [{ type: 'text', text: 'Hi there' }] },
      { role: 'system', content: expect.stringContaining(localIso(T0)) },
    ]);
    expect(events.map((e) => e.type)).toEqual(['thinking', 'streaming', 'streaming', 'settled']);
    expect(events[0]).toMatchObject({ entry: { kind: 'user', text: 'Hi there' } });
    expect(events.filter((e) => e.type === 'streaming').at(-1)).toMatchObject({ type: 'streaming', text: 'Hello Ada!' });
  });

  it('tells her in the context note, and only there, that a spoken turn will be read aloud', async () => {
    boot(steps(reply(thinking(0), text('Hello, Ada.')), reply(thinking(1), text('Typed back.'))));
    expect(engine.send('Hello out loud', { spoken: true, from: 'companion' })).toEqual({ ok: true });
    await engine.idle();
    now += 60_000;
    await say('Now typed');
    const [first, second] = requests() as [Sent, Sent];
    const notes = (sent: Sent) => sent.messages.filter((m) => m.role === 'system').map((m) => String(m.content));
    expect(notes(first)).toEqual([expect.stringContaining('read aloud')]);
    expect(notes(second)).toEqual([notes(first)[0], expect.not.stringContaining('read aloud')]);
    expect(JSON.stringify(first.system)).toBe(JSON.stringify(second.system));
    expect(JSON.stringify(first.system) + JSON.stringify(first.tools)).not.toContain('read aloud');
    expect(shown()[0]).toEqual(['user', 'Hello out loud']);
  });

  it('refuses an empty message, one too long, and one while she is answering', async () => {
    boot(steps({ ...reply(text('One moment')), hang: true }));
    expect(engine.send('   ', TYPED)).toEqual({ ok: false, error: 'empty' });
    expect(engine.send('x'.repeat(4001), TYPED)).toEqual({ ok: false, error: 'too-long' });
    expect(engine.send('first', TYPED)).toEqual({ ok: true });
    expect(engine.send('second', TYPED)).toEqual({ ok: false, error: 'busy' });
    expect(engine.view().turn).not.toBeNull();
    engine.stop();
    await engine.idle();
    expect(engine.view().turn).toBeNull();
  });

  it('without credentials, says so and touches nothing', async () => {
    boot(null);
    expect(engine.send('Hello?', { spoken: false, from: 'world' })).toEqual({ ok: true });
    expect(settled()).toMatchObject({ problem: 'no-credentials', returned: { text: 'Hello?', to: 'world' } });
    expect(db.conversations.latest()).toBeNull();
  });
});

describe('a conversation that cannot be read', () => {
  it('still settles the turn, gives the message back, and leaves her free for the next one', async () => {
    let broken = false;
    const table: ConversationTable = {
      ...db.conversations,
      latest: () => {
        if (broken) throw new Error('disk I/O error');
        return db.conversations.latest();
      },
    };
    // The read breaks once she is answering: the turn starts fine and settles on a table it cannot read.
    boot((_r, i) => {
      broken = i === 0;
      return reply(thinking(i), text('Hi'));
    }, table);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(engine.send('Hello', TYPED)).toEqual({ ok: true });
    await engine.idle();
    expect(settled()).toMatchObject({ view: null, problem: 'failed', returned: { text: 'Hello', to: 'companion' } });
    expect(logged).toHaveBeenCalledWith('[orca] the chat could not be read', expect.any(Error));
    broken = false;
    expect(engine.send('Again', TYPED)).toEqual({ ok: true });
    await engine.idle();
    expect(settled()).toMatchObject({ problem: null, returned: null, view: { turn: null } });
  });
});

describe('a window opened mid-turn', () => {
  it('gets the turn so far, and the number of the last event it holds', async () => {
    boot(
      steps(
        reply(thinking(0), text('Hi')),
        { content: [thinking(1), text('On it.'), toolUse('toolu_1', 'add_reminder', { text: 'Stretch', due: localIso(T0 + 2 * HOUR) })], stopReason: 'tool_use' },
        { ...reply(thinking(2), text('Still talking ')), hang: true },
      ),
    );
    await say('Hello');
    engine.send('Remind me to stretch', TYPED);
    await vi.waitUntil(() => events.some((e) => e.type === 'streaming' && e.text === 'Still talking'));
    expect(events.map((e) => e.seq)).toEqual(events.map((_, i) => i + 1));
    expect(engine.view()).toEqual({
      entries: [expect.objectContaining({ kind: 'user', text: 'Hello' }), expect.objectContaining({ kind: 'reply', text: 'Hi' })],
      turn: {
        lines: [
          expect.objectContaining({ kind: 'user', text: 'Remind me to stretch' }),
          expect.objectContaining({ kind: 'reply', text: 'On it.' }),
          expect.objectContaining({ kind: 'action', text: expect.stringMatching(/^Reminder set for .+: Stretch$/) }),
        ],
        streaming: 'Still talking',
      },
      seq: events.length,
    });
    engine.stop();
    await engine.idle();
    expect(engine.view()).toMatchObject({ turn: null, seq: events.length });
  });
});

describe('a tool turn', () => {
  const due = () => localIso(T0 + 2 * HOUR);

  it('runs the checked tool, answers with its result, and shows what she did', async () => {
    boot(
      steps(
        { content: [thinking(0), text('On it.'), toolUse('toolu_1', 'add_reminder', { text: 'Stretch', due: due() })], stopReason: 'tool_use' },
        reply(thinking(1), text('Done, 11:00 it is.')),
      ),
    );
    await say('Remind me to stretch in two hours');
    expect(reminders.list()).toEqual([expect.objectContaining({ text: 'Stretch', dueAt: T0 + 2 * HOUR })]);
    const [first, second] = requests();
    expect(second!.messages.slice(0, first!.messages.length)).toEqual(first!.messages);
    const [assistant, results] = second!.messages.slice(first!.messages.length);
    // Her tool call goes back verbatim, thinking block included, then one result per call.
    expect(assistant).toEqual({ role: 'assistant', content: [thinking(0), text('On it.'), toolUse('toolu_1', 'add_reminder', { text: 'Stretch', due: due() })] });
    expect(results).toMatchObject({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1' }] });
    expect((results!.content as Anthropic.Beta.BetaToolResultBlockParam[])[0]!.is_error).toBeUndefined();
    expect(shown()).toEqual([
      ['user', 'Remind me to stretch in two hours'],
      ['reply', 'On it.'],
      ['action', expect.stringMatching(/^Reminder set for .+: Stretch$/)],
      ['reply', 'Done, 11:00 it is.'],
    ]);
    expect(events.find((e) => e.type === 'action')).toMatchObject({ entry: { kind: 'action', text: expect.stringContaining('Stretch') } });
  });

  it('answers input that breaks the schema with an error, without running the tool', async () => {
    boot(
      steps(
        { content: [thinking(0), toolUse('toolu_1', 'add_reminder', { text: 'Stretch', due: due(), repeat: 'daily' })], stopReason: 'tool_use' },
        reply(thinking(1), text('Hmm, that did not work.')),
      ),
    );
    await say('Remind me to stretch every day');
    expect(reminders.list()).toEqual([]);
    const result = (requests()[1]!.messages.at(-1)!.content as Anthropic.Beta.BetaToolResultBlockParam[])[0]!;
    expect(result).toMatchObject({ type: 'tool_result', tool_use_id: 'toolu_1', is_error: true });
    expect(JSON.parse(String(result.content))).toHaveProperty('INVALID_JSON');
    expect(shown().map(([kind]) => kind)).toEqual(['user', 'reply']);
  });

  it(`stops calling tools after ${MAX_ROUNDS} requests in one turn`, async () => {
    boot((_r, i) => ({ content: [thinking(i), toolUse(`toolu_${i}`, 'list_reminders', {})], stopReason: 'tool_use' }));
    const done = await say('Check my reminders');
    expect(requests()).toHaveLength(MAX_ROUNDS);
    expect(done).toMatchObject({ problem: 'tool-limit', returned: null });
    // Every call she made has its result stored, so the next request is well formed.
    const stored = db.conversations.messages(db.conversations.latest()!.id);
    expect(stored.map((m) => m.role)).toEqual(['user', 'system', ...Array.from({ length: MAX_ROUNDS }, () => ['assistant', 'user']).flat()]);
  });
});

describe('turns that end early', () => {
  it('discards a refused reply and gives the message back', async () => {
    boot(steps({ content: [thinking(0), text('I can')], stopReason: 'refusal' }));
    const done = await say('Something she refuses');
    expect(done).toMatchObject({ problem: 'refused', returned: { text: 'Something she refuses', to: 'companion' }, view: { entries: [] } });
    expect(db.conversations.messages(db.conversations.latest()!.id)).toEqual([]);
  });

  it('keeps the rounds before a refusal', async () => {
    boot(
      steps(
        { content: [thinking(0), toolUse('toolu_1', 'list_reminders', {})], stopReason: 'tool_use' },
        { content: [thinking(1), text('Well')], stopReason: 'refusal' },
      ),
    );
    const done = await say('What reminders do I have?');
    expect(done).toMatchObject({ problem: 'refused', returned: null });
    expect(shown()).toEqual([
      ['user', 'What reminders do I have?'],
      ['action', 'Checked your reminders'],
    ]);
  });

  it('keeps a reply cut off by max_tokens, and says so', async () => {
    boot(steps({ content: [thinking(0), text('Once upon a')], stopReason: 'max_tokens' }));
    expect(await say('Tell me a long story')).toMatchObject({ problem: 'cut-short', returned: null });
    expect(shown().at(-1)).toEqual(['reply', 'Once upon a']);
  });

  it('never runs a tool call cut off by max_tokens', async () => {
    boot(steps({ content: [thinking(0), toolUse('toolu_1', 'add_reminder', { text: 'Str' })], stopReason: 'max_tokens' }));
    expect(await say('Remind me to stretch')).toMatchObject({ problem: 'cut-short', returned: { text: 'Remind me to stretch', to: 'companion' } });
    expect(reminders.list()).toEqual([]);
  });

  it('continues a paused turn by sending her message back', async () => {
    const paused = [thinking(0), text('Let me think.')];
    boot(steps({ content: paused, stopReason: 'pause_turn' }, reply(thinking(1), text('Got it.'))));
    expect(await say('A hard question')).toMatchObject({ problem: null });
    expect(requests()[1]!.messages.at(-1)).toEqual({ role: 'assistant', content: paused });
    expect(shown().slice(1)).toEqual([
      ['reply', 'Let me think.'],
      ['reply', 'Got it.'],
    ]);
  });

  it('keeps what she had said when stopped, as text only', async () => {
    boot(steps({ ...reply(thinking(0), text('Here is the first part ')), hang: true }));
    engine.send('Tell me everything', TYPED);
    await vi.waitUntil(() => events.some((e) => e.type === 'streaming' && e.text === 'Here is the first part'));
    engine.stop();
    await engine.idle();
    expect(settled()).toMatchObject({ problem: 'stopped', returned: null });
    const stored = db.conversations.messages(db.conversations.latest()!.id);
    expect(JSON.parse(stored.at(-1)!.content)).toEqual([{ type: 'text', text: 'Here is the first part' }]);
  });

  it('gives the message back when stopped before she said anything', async () => {
    boot(steps({ ...reply(thinking(0)), hang: true }));
    engine.send('Hello', TYPED);
    engine.stop();
    await engine.idle();
    expect(settled()).toMatchObject({ problem: 'stopped', returned: { text: 'Hello', to: 'companion' }, view: { entries: [] } });
  });

  it('reports a failed request as its problem', async () => {
    boot(steps(new ProviderError('offline', 'APIConnectionError')));
    expect(await say('Are you there?')).toMatchObject({ problem: 'offline', returned: { text: 'Are you there?', to: 'companion' } });
  });

  it('gives a message back to the window it came from', async () => {
    boot(() => new ProviderError('offline', 'APIConnectionError'));
    const back = async (mode: TurnMode) => {
      expect(engine.send('Are you there?', mode)).toEqual({ ok: true });
      await engine.idle();
      return settled().returned;
    };
    expect(await back({ spoken: false, from: 'world' })).toEqual({ text: 'Are you there?', to: 'world' });
    expect(await back({ spoken: true, from: 'companion' })).toEqual({ text: 'Are you there?', to: 'companion' });
  });
});

describe('the conversation across turns', () => {
  const chat = async (words: string, answer: string) => {
    await say(words);
    return answer;
  };

  it('replays every earlier request byte for byte, then appends: prefix stability', async () => {
    const answers = [reply(thinking(0), text('Hi!')), { content: [thinking(1), toolUse('toolu_1', 'list_reminders', {})], stopReason: 'tool_use' as const }, reply(thinking(2), text('None yet.')), reply(thinking(3), text('Bye!'))];
    boot(steps(...answers));
    await chat('Hello', 'Hi!');
    now += 60_000;
    await chat('Any reminders?', 'None yet.');
    now += 60_000;
    await chat('Bye', 'Bye!');
    const raw = provider!.requests;
    for (let n = 1; n < raw.length; n++) {
      const before = JSON.parse(raw[n - 1]!) as Sent;
      const after = JSON.parse(raw[n]!) as Sent;
      expect(JSON.stringify(after.system)).toBe(JSON.stringify(before.system));
      expect(JSON.stringify(after.tools)).toBe(JSON.stringify(before.tools));
      // Every earlier message, as the same bytes.
      expect(JSON.stringify(after.messages.slice(0, before.messages.length))).toBe(JSON.stringify(before.messages));
      // Then her reply to it, verbatim with its thinking block.
      expect(after.messages[before.messages.length]).toEqual({ role: 'assistant', content: answers[n - 1]!.content });
    }
    // A new turn appends their message and a fresh context note; earlier notes stay as they were.
    const last = JSON.parse(raw.at(-1)!) as Sent;
    expect(last.messages.slice(-2)).toEqual([
      { role: 'user', content: [{ type: 'text', text: 'Bye' }] },
      { role: 'system', content: expect.stringContaining(localIso(T0 + 120_000)) },
    ]);
    expect(last.messages.filter((m) => m.role === 'system').map((m) => m.content)).toEqual([
      expect.stringContaining(localIso(T0)),
      expect.stringContaining(localIso(T0 + 60_000)),
      expect.stringContaining(localIso(T0 + 120_000)),
    ]);
  });

  it('comes back after a restart, and continues from the stored bytes', async () => {
    boot(steps(reply(thinking(0), text('Nice to meet you.'))));
    await say('I am Ada');
    const before = JSON.parse(provider!.requests[0]!) as Sent;
    reminders.stop();
    db.close();

    db = openDatabase(path.join(temp, 'orca.db'));
    now += 5 * 60_000;
    boot(steps(reply(thinking(1), text('Of course, Ada.'))));
    expect(shown()).toEqual([
      ['user', 'I am Ada'],
      ['reply', 'Nice to meet you.'],
    ]);
    await say('Remember me?');
    const after = lastRequest();
    expect(JSON.stringify(after.messages.slice(0, before.messages.length))).toBe(JSON.stringify(before.messages));
    expect(after.messages[before.messages.length]).toEqual({ role: 'assistant', content: [thinking(0), text('Nice to meet you.')] });
    expect(shown()).toHaveLength(4);
  });

  it('stores timings and usage with each turn', async () => {
    boot(steps({ ...reply(thinking(0), text('Hi')), usage }));
    await say('Hello');
    const [turn] = query('SELECT * FROM turns');
    expect(turn).toMatchObject({ requests: 1, input_tokens: 10, cache_read_tokens: 2000, cache_write_tokens: 30, output_tokens: 40, outcome: 'done' });
    expect(turn!['first_text_ms']).toEqual(expect.any(Number));
    const assistant = db.conversations.messages(db.conversations.latest()!.id).at(-1)!;
    expect(assistant.role).toBe('assistant');
  });
});

describe('when a new conversation starts', () => {
  const talk = async () => {
    await say('Hello');
    return db.conversations.latest()!.id;
  };
  const always: Script = (_r, i) => reply(thinking(i), text(`Reply ${i}`));

  it(`after ${IDLE_GAP_MS / HOUR} hours without a message`, async () => {
    boot(always);
    const first = await talk();
    now += IDLE_GAP_MS - 1;
    expect(await talk()).toBe(first);
    now += IDLE_GAP_MS + 1;
    expect(engine.view().entries).toEqual([]);
    const third = await talk();
    expect(third).not.toBe(first);
    expect(lastRequest().messages.map((m) => m.role)).toEqual(['user', 'system']);
  });

  it('with a new persona version, a changed prefix, or another model', async () => {
    boot(always);
    const first = await talk();
    const next = String(Number(PERSONA.version) + 1);
    prefix = frozenPrefix({ version: next, text: PERSONA.text });
    boot(always);
    const second = await talk();
    expect(second).not.toBe(first);
    prefix = frozenPrefix({ version: next, text: `${PERSONA.text}\nBe brief.` });
    boot(always);
    const third = await talk();
    expect(third).not.toBe(second);
    model = 'claude-sonnet-5-5';
    boot(always);
    expect(await talk()).not.toBe(third);
    expect(count('conversations')).toBe(4);
  });

  it('on New chat, keeping the old conversation stored', async () => {
    boot(always);
    const first = await talk();
    await engine.newChat();
    await engine.newChat();
    expect(events.at(-1)).toMatchObject({ type: 'reset', view: { entries: [], turn: null } });
    const second = await talk();
    expect(second).not.toBe(first);
    expect(lastRequest().messages.map((m) => m.role)).toEqual(['user', 'system']);
    expect(count('conversations')).toBe(2);
  });
});

describe('deleting', () => {
  it('Delete all stops her and leaves nothing', async () => {
    boot(steps(reply(thinking(0), text('Hi')), { ...reply(thinking(1), text('Still talking ')), hang: true }));
    await say('Hello');
    engine.send('Keep going', TYPED);
    await vi.waitUntil(() => events.some((e) => e.type === 'streaming' && e.text === 'Still talking'));
    await engine.deleteAll();
    expect(events.at(-1)).toMatchObject({ type: 'reset', view: { entries: [], turn: null } });
    for (const table of ['conversations', 'turns', 'messages']) expect(count(table)).toBe(0);
  });

  it('retention deletes whole conversations idle for longer, never the live one', async () => {
    boot((_r, i) => reply(thinking(i), text(`Reply ${i}`)));
    await say('An old chat');
    now += 31 * DAY;
    await say('A new chat');
    engine.prune();
    expect(count('conversations')).toBe(1);
    expect(shown()[0]).toEqual(['user', 'A new chat']);
    now += 29 * DAY;
    engine.prune();
    expect(count('conversations')).toBe(1);
  });
});
