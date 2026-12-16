// @vitest-environment node
import type Anthropic from '@anthropic-ai/sdk';
import { createContext } from '../context/context';
import { createMemory } from '../context/memory';
import { createFocus } from '../focus/focus';
import { AuthenticationError } from '@anthropic-ai/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatEvent } from '../../../src/platform/contract';
import type { Share } from '../../../src/context/share';
import { createReminders, type Reminders } from '../reminders/scheduler';
import { openDatabase, type Database } from '../state/db';
import { createAssistant, profileNames, PRUNE_EVERY_MS, type Assistant, type AssistantDeps } from './assistant';
import { BUILTIN_ITEMS } from '../../../src/wardrobe/builtins';
import { createCredentials, type Keyring } from './credentials';
import { frozenPrefix, PERSONA } from './prompt';
import { ProviderError } from './provider';
import { createScriptedProvider, demoScript } from './scripted';

/** A made-up key in the real shape. Never a real credential. */
const KEY = 'sk-ant-test-0000-not-a-real-key-ABCDEFGH';

/** Stands in for the OS keyring: reversible, and never the plain text. */
const fakeKeyring = (): Keyring => ({
  usable: () => true,
  encrypt: (plain) => Buffer.from(`enc:${[...plain].reverse().join('')}`),
  decrypt: (cipher) => [...cipher.toString().slice(4)].reverse().join(''),
});

let db: Database;
let reminders: Reminders;
let events: ChatEvent[];
let clientsMade: (string | undefined)[];
let assistant: Assistant;
/** The text from VS Code that waits, and what main did with it. */
let held: Share | null;
let shareCalls: string[];
const waiting: AssistantDeps['share'] = {
  pending: () => held,
  take: (id) => {
    shareCalls.push(`take ${id}`);
    const taken = held?.id === id ? held : null;
    held = null;
    return taken;
  },
  restore: (share) => {
    shareCalls.push(`restore ${share.id}`);
    held ??= share;
  },
};

/** A client whose every request is refused as unauthorized, as with a revoked key. */
const refusingClient = {
  beta: {
    messages: {
      stream: () => ({
        on: () => undefined,
        finalMessage: async () => {
          throw new AuthenticationError(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, undefined, new Headers());
        },
      }),
    },
  },
} as unknown as Anthropic;

const deps = (): AssistantDeps => ({
  kv: db.kv,
  conversations: db.conversations,
  prefix: frozenPrefix(PERSONA),
  credentials: createCredentials({
    kv: db.kv,
    keyring: fakeKeyring(),
    env: {},
    hasProfile: async () => false,
    makeClient: (apiKey) => {
      clientsMade.push(apiKey);
      return refusingClient;
    },
  }),
  scripted: null,
  reminders,
  openWorld: () => {},
  focus: createFocus({ kv: db.kv, publish: () => undefined }),
  context: createContext({ kv: db.kv, publish: () => {} }),
  appCategory: { current: () => null },
  share: waiting,
  memory: createMemory({ table: db.memories, paused: () => false, guessMood: () => true, changed: () => {}, withdrawn: () => {} }),
  wardrobeItems: BUILTIN_ITEMS,
  update: () => {},
  celebrate: () => {},
  emit: (event) => events.push(event),
});

beforeEach(() => {
  db = openDatabase(':memory:');
  events = [];
  clientsMade = [];
  held = null;
  shareCalls = [];
  reminders = createReminders({ table: db.reminders, fire: () => {}, changed: () => {} });
  assistant = createAssistant(deps());
});
afterEach(() => {
  assistant.stop();
  vi.useRealTimers();
  reminders.stop();
  db.close();
  vi.restoreAllMocks();
});

describe('the key stays in main', () => {
  it('appears in no answer to a page, no chat event and no log line', async () => {
    const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
    const answers: unknown[] = [];
    await assistant.start();
    answers.push(await assistant.status());
    answers.push(await assistant.saveKey(KEY));
    answers.push(await assistant.status());
    answers.push(await assistant.setModel('claude-opus-5-5'));
    answers.push(await assistant.setRetention(7));
    answers.push(assistant.send('Hello', { spoken: false, from: 'companion' }));
    await assistant.engine.idle();
    answers.push(assistant.engine.view());
    answers.push(await assistant.removeKey());

    // The key was really used: the client was built with it, and the request was refused.
    expect(clientsMade).toEqual([KEY]);
    expect(events.at(-1)).toMatchObject({ type: 'settled', problem: 'auth', returned: { text: 'Hello', to: 'companion' } });
    expect(answers[1]).toEqual({ ok: true, status: expect.objectContaining({ credentials: 'saved-key', keySaved: true }) });

    const everything = JSON.stringify([answers, events, logged.map((spy) => spy.mock.calls.map((call) => call.map(String)))]);
    expect(everything).not.toContain(KEY);
    expect(everything).not.toContain(KEY.slice(-12));
  });

  it('reports only whether a key is saved and where access comes from', async () => {
    expect(await assistant.status()).toEqual({ credentials: 'none', keySaved: false, keyring: true, retentionDays: 30, model: 'claude-opus-5-5' });
  });
});

describe('text from VS Code sent with a message', () => {
  const mode = { spoken: false, from: 'companion' } as const;
  const share = { id: 9, language: 'python', lines: 1, text: 'print(1)' };

  it('goes only when it is the text the page was showing', async () => {
    held = share;
    expect(assistant.sendWithShare('Hi', mode, 8)).toEqual({ ok: false, error: 'share-changed' });
    expect(assistant.sendWithShare('Hi', mode, undefined)).toEqual({ ok: false, error: 'share-changed' });
    expect(assistant.sendWithShare(5, mode, 9)).toEqual({ ok: false, error: 'empty' });
    held = null;
    expect(assistant.sendWithShare('Hi', mode, 9)).toEqual({ ok: false, error: 'share-changed' });
    expect(events).toEqual([]);
    expect(shareCalls).toEqual([]);
  });

  it('is taken once it is sent, and put back waiting when the message could not be answered', async () => {
    await assistant.start();
    held = share;
    expect(assistant.sendWithShare('Hi', mode, 9)).toEqual({ ok: true });
    await assistant.engine.idle();
    expect(events.at(-1)).toMatchObject({ type: 'settled', problem: 'no-credentials', returned: { text: 'Hi' } });
    expect(shareCalls).toEqual(['take 9', 'restore 9']);
    expect(held).toEqual(share);
  });

  it('is gone for good once she answered', async () => {
    assistant.stop();
    assistant = createAssistant({ ...deps(), scripted: createScriptedProvider(demoScript(Date.now)) });
    held = share;
    expect(assistant.sendWithShare('Hi', mode, 9)).toEqual({ ok: true });
    await assistant.engine.idle();
    expect(events.at(-1)).toMatchObject({ type: 'settled', problem: null, returned: null });
    expect(shareCalls).toEqual(['take 9']);
    expect(held).toBeNull();
  });

  it('stays waiting when the message was refused before it started', () => {
    held = share;
    expect(assistant.sendWithShare('x'.repeat(5000), mode, 9)).toEqual({ ok: false, error: 'too-long' });
    expect(held).toEqual(share);
  });

  it('stays with the turn that carries it when another send is refused as busy, so it goes back to waiting if that turn fails', async () => {
    const failures: (() => void)[] = [];
    assistant.stop();
    assistant = createAssistant({ ...deps(), scripted: { reply: () => new Promise<never>((_, reject) => failures.push(() => reject(new ProviderError('offline', 'the network went away')))) } });
    const first = { id: 1, language: 'python', lines: 1, text: 'print(1)' };
    const second = { id: 2, language: 'python', lines: 1, text: 'print(2)' };
    held = first;
    expect(assistant.sendWithShare('First', mode, 1)).toEqual({ ok: true });
    held = second;
    expect(assistant.sendWithShare('Second', mode, 2)).toEqual({ ok: false, error: 'busy' });
    expect(held).toEqual(second);
    held = null;
    await vi.waitFor(() => expect(failures).toHaveLength(1));
    failures[0]!();
    await assistant.engine.idle();
    expect(events.at(-1)).toMatchObject({ type: 'settled', problem: 'offline', returned: { text: 'First' } });
    expect(held).toEqual(first);
    expect(shareCalls).toEqual(['take 1', 'take 2', 'restore 2', 'restore 1']);
  });
});

describe('chat settings', () => {
  it('keeps a retention from the offered choices only', async () => {
    expect((await assistant.setRetention(90)).retentionDays).toBe(90);
    expect((await assistant.setRetention(3)).retentionDays).toBe(90);
    expect((await assistant.setRetention('7')).retentionDays).toBe(90);
  });

  it('takes only a model that serves her request, and starts the chat shown over when it changes', async () => {
    // claude-haiku-4-5 is a real model, but it refuses the effort setting her request sends.
    for (const refused of ['claude-haiku-4-5', 'claude-sonnet-5', 'not a model!', ' claude-sonnet-5-5 ', 42]) {
      expect(await assistant.setModel(refused)).toEqual({ ok: false, error: 'bad-model' });
    }
    expect(events).toEqual([]);
    expect(await assistant.setModel('claude-sonnet-5-5')).toMatchObject({ ok: true, status: { model: 'claude-sonnet-5-5' } });
    expect(events.at(-1)).toMatchObject({ type: 'reset', view: { entries: [], turn: null } });
  });

  it('falls back to the default when the stored model is no longer offered', async () => {
    db.kv.set('shell.assistant.model', 'claude-haiku-4-5');
    expect((await assistant.status()).model).toBe('claude-opus-5-5');
  });

  it('without credentials, sends nothing and says so', async () => {
    await assistant.start();
    expect(assistant.send('Hi', { spoken: false, from: 'world' })).toEqual({ ok: true });
    expect(events.at(-1)).toMatchObject({ type: 'settled', problem: 'no-credentials', returned: { text: 'Hi', to: 'world' } });
    expect(clientsMade).toEqual([]);
  });

  it('ignores a message that is not text', () => {
    expect(assistant.send({ text: 'Hi' }, { spoken: false, from: 'world' })).toEqual({ ok: false, error: 'empty' });
  });
});

describe('retention while ORCA stays open', () => {
  const DAY = 86_400_000;

  it('deletes a conversation past the setting on the hourly check, with no new turn, until stopped at quit', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    let now = Date.UTC(2026, 11, 1, 9);
    const timed = createAssistant({ ...deps(), clock: () => now });
    const conversation = (id: string) => db.conversations.start({ id, startedAt: now, lastAt: now, personaVersion: '2', prefixHash: 'h', model: 'claude-opus-5-5' });

    conversation('quiet');
    await timed.start();
    await timed.setRetention(1);
    now += DAY + 1;
    expect(db.conversations.exists('quiet')).toBe(true);
    vi.advanceTimersByTime(PRUNE_EVERY_MS);
    expect(db.conversations.exists('quiet')).toBe(false);

    timed.stop();
    conversation('after-quit');
    now += DAY + 1;
    vi.advanceTimersByTime(PRUNE_EVERY_MS * 2);
    expect(db.conversations.exists('after-quit')).toBe(true);
  });
});

describe('names for the context note', () => {
  it('come from the stored profile', () => {
    expect(profileNames(JSON.stringify({ state: { name: ' Ada ', twinName: 'Nova' }, version: 0 }))).toEqual({ twin: 'Nova', person: 'Ada' });
    expect(profileNames(null)).toEqual({ twin: 'Muse', person: null });
    expect(profileNames('{broken')).toEqual({ twin: 'Muse', person: null });
  });
});
