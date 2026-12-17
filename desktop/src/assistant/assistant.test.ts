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
import { createAssistant, FREE_CHECK_MS, OPENROUTER_KEY, profileNames, PRUNE_EVERY_MS, type Assistant, type AssistantDeps } from './assistant';
import { BUILTIN_ITEMS } from '../../../src/wardrobe/builtins';
import { createCredentials, savedSecret, type Keyring } from './credentials';
import { data, DONE, fakeFetch, finishChunk, sseResponse, textChunk, type SentRequest } from './openrouterFake';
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

/** A made-up OpenRouter key. Never a real credential. */
const OR_KEY = 'sk-or-v1-test-0000-not-a-real-key-ABCDEFGH';

/** The fake OpenRouter: free models, and a reply that calls `try_item` and then answers from its result. */
const MODELS = { data: [{ id: 'vendor/model:free', name: 'Model (free)', pricing: { prompt: '0', completion: '0' } }, { id: 'vendor/paid', name: 'Paid', pricing: { prompt: '1', completion: '1' } }] };
const openRouterAnswer = (request: SentRequest) => {
  if (request.url.endsWith('/models?supported_parameters=tools')) return Response.json(MODELS);
  const messages = (request.body as { messages: { role: string }[] }).messages;
  if (messages.at(-1)!.role === 'tool') return sseResponse([textChunk('Wearing it.'), finishChunk('stop'), DONE]);
  return sseResponse([textChunk('Okay.'), data({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'try_item', arguments: '{"item":"Mini handbag"}' } }] } }] }), finishChunk('tool_calls'), DONE]);
};

let db: Database;
let reminders: Reminders;
let openRouter: ReturnType<typeof fakeFetch>;
let updates: string[];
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
  openRouter: { key: savedSecret(db.kv, fakeKeyring(), OPENROUTER_KEY), baseUrl: 'http://127.0.0.1:1/api/v1', fetch: openRouter.send },
  reminders,
  openWorld: () => {},
  focus: createFocus({ kv: db.kv, publish: () => undefined }),
  context: createContext({ kv: db.kv, publish: () => {} }),
  appCategory: { current: () => null },
  share: waiting,
  memory: createMemory({ table: db.memories, paused: () => false, guessMood: () => true, changed: () => {}, withdrawn: () => {} }),
  wardrobeItems: BUILTIN_ITEMS,
  update: (key) => void updates.push(key),
  celebrate: () => {},
  emit: (event) => events.push(event),
});

beforeEach(() => {
  db = openDatabase(':memory:');
  events = [];
  clientsMade = [];
  held = null;
  shareCalls = [];
  updates = [];
  openRouter = fakeFetch(openRouterAnswer);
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
    expect(await assistant.status()).toEqual({ provider: 'claude', credentials: 'none', keySaved: false, keyring: true, retentionDays: 30, model: 'claude-opus-5-5', openRouter: { keySaved: false, model: null } });
  });
});

describe('chatting through OpenRouter', () => {
  const mode = { spoken: false, from: 'companion' } as const;

  async function setUp() {
    await assistant.setProvider('openrouter');
    await assistant.saveOpenRouterKey(OR_KEY);
    await assistant.openRouterModels();
    return assistant.setOpenRouterModel('vendor/model:free');
  }

  it('runs her tools, and the key appears in no answer, event, log line or stored row, only in the request to OpenRouter', async () => {
    const logged = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
    const answers: unknown[] = [await assistant.status(), await assistant.setProvider('openrouter'), await assistant.saveOpenRouterKey(OR_KEY), await assistant.openRouterModels()];
    answers.push(await assistant.setOpenRouterModel('vendor/model:free'));
    answers.push(assistant.send('Try on Mini handbag', mode));
    await assistant.engine.idle();
    answers.push(assistant.engine.view(), await assistant.status());

    const chats = openRouter.requests.filter((r) => r.url.endsWith('/chat/completions'));
    expect(chats).toHaveLength(2);
    expect(chats.every((r) => r.headers['authorization'] === `Bearer ${OR_KEY}`)).toBe(true);
    expect(openRouter.requests[0]!.headers).not.toHaveProperty('authorization');
    expect(chats[1]!.body).toMatchObject({ model: 'vendor/model:free', messages: expect.arrayContaining([{ role: 'tool', tool_call_id: 'call_1', content: expect.stringContaining('"ok":true') }]) });
    expect(updates).toContain('orca.closet.v1');
    expect(assistant.engine.view().entries.map((e) => e.text)).toEqual(['Try on Mini handbag', 'Okay.', 'Put on Mini handbag', 'Wearing it.']);

    const rows = JSON.stringify(db.kv.entries());
    const everything = JSON.stringify([answers, events, rows, db.conversations.messages(db.conversations.latest()!.id), logged.map((spy) => spy.mock.calls.map((call) => call.map(String)))]);
    expect(db.kv.get(OPENROUTER_KEY)).not.toBeNull();
    expect(everything).not.toContain(OR_KEY);
    expect(everything).not.toContain(OR_KEY.slice(-12));
  });

  it('says how to set it up: a key first, then a model, and sends nothing until both are there', async () => {
    await assistant.setProvider('openrouter');
    assistant.send('Hi', mode);
    expect(events.at(-1)).toMatchObject({ type: 'settled', problem: 'no-credentials', returned: { text: 'Hi' } });
    await assistant.saveOpenRouterKey(OR_KEY);
    assistant.send('Hi', mode);
    expect(events.at(-1)).toMatchObject({ type: 'settled', problem: 'no-model', returned: { text: 'Hi' } });
    expect(openRouter.requests).toEqual([]);
  });

  it('lets a page pick only a free model from the list main last fetched, and keeps it after it leaves the list', async () => {
    await assistant.setProvider('openrouter');
    expect(await assistant.setOpenRouterModel('vendor/model:free')).toEqual({ ok: false, error: 'bad-model' });
    await assistant.openRouterModels();
    expect(await assistant.setOpenRouterModel('vendor/paid')).toEqual({ ok: false, error: 'bad-model' });
    expect(await assistant.setOpenRouterModel(42)).toEqual({ ok: false, error: 'bad-model' });
    expect(await assistant.setOpenRouterModel('vendor/model:free')).toMatchObject({ ok: true, status: { openRouter: { model: 'vendor/model:free' } } });
    openRouter = fakeFetch(() => Response.json({ data: [] }));
    assistant.stop();
    assistant = createAssistant(deps());
    expect(await assistant.openRouterModels()).toEqual({ ok: true, models: [] });
    expect((await assistant.status()).openRouter.model).toBe('vendor/model:free');
  });

  it('starts the chat shown over on a switch either way, and keeps the Claude model for the way back', async () => {
    await assistant.setModel('claude-sonnet-5-5');
    events = [];
    expect(await setUp()).toMatchObject({ ok: true, status: { provider: 'openrouter', model: 'claude-sonnet-5-5' } });
    expect(events.filter((e) => e.type === 'reset')).toHaveLength(2);
    assistant.send('Try on Mini handbag', mode);
    await assistant.engine.idle();
    expect(assistant.engine.view().entries).toHaveLength(4);
    expect(db.conversations.latest()!.model).toBe('openrouter:vendor/model:free');
    expect(await assistant.setProvider('claude')).toMatchObject({ provider: 'claude', model: 'claude-sonnet-5-5' });
    expect(events.at(-1)).toMatchObject({ type: 'reset', view: { entries: [] } });
    expect(await assistant.setProvider('openrouter')).toMatchObject({ provider: 'openrouter' });
    expect(assistant.engine.view().entries).toHaveLength(4);
    events = [];
    expect(await assistant.setProvider('nobody')).toMatchObject({ provider: 'openrouter' });
    expect(events).toEqual([]);
  });

  describe('switched while she is answering', () => {
    const halfway = () => {
      openRouter = fakeFetch((request, _i, signal) =>
        request.url.includes('/models') ? Response.json(MODELS) : sseResponse([textChunk('I was saying')], { hang: true, signal }),
      );
      assistant.stop();
      assistant = createAssistant(deps());
    };
    const startAnswering = async () => {
      await setUp();
      assistant.send('Tell me a story', mode);
      await vi.waitUntil(() => events.some((e) => e.type === 'streaming' && e.text === 'I was saying'));
      events = [];
    };

    it('stops the reply before the switch, keeps what she had said with the old chat, and shows the new one empty', async () => {
      halfway();
      await startAnswering();
      expect(await assistant.setProvider('claude')).toMatchObject({ provider: 'claude' });
      expect(events.map((e) => e.type)).toEqual(['settled', 'reset']);
      expect(events[0]).toMatchObject({ problem: 'stopped', returned: null });
      expect(events[1]).toMatchObject({ view: { entries: [], turn: null } });
      expect(assistant.send('Hi', mode)).toEqual({ ok: true });
      await assistant.engine.idle();
      await assistant.setProvider('openrouter');
      expect(assistant.engine.view().entries.map((e) => e.text)).toEqual(['Tell me a story', 'I was saying']);
    });

    it('stops the reply when another free model is picked too', async () => {
      halfway();
      MODELS.data.push({ id: 'vendor/other:free', name: 'Other (free)', pricing: { prompt: '0', completion: '0' } });
      try {
        await startAnswering();
        await assistant.openRouterModels();
        expect(await assistant.setOpenRouterModel('vendor/other:free')).toMatchObject({ ok: true });
        expect(events.map((e) => e.type)).toEqual(['settled', 'reset']);
        expect(assistant.send('Hi', mode)).toEqual({ ok: true });
      } finally {
        MODELS.data.pop();
      }
    });
  });

  describe('a model picked while free, without :free in its id', () => {
    let now: number;
    let zeroPrice: string;
    let listAnswer: () => Response;
    const zero = () => ({ data: [{ id: 'vendor/zero', name: 'Zero', pricing: { prompt: zeroPrice, completion: zeroPrice } }, ...MODELS.data] });
    const lists = () => openRouter.requests.filter((r) => r.url.includes('/models')).length;
    const chats = () => openRouter.requests.filter((r) => r.url.endsWith('/chat/completions')).length;
    const restart = () => {
      assistant.stop();
      assistant = createAssistant({ ...deps(), clock: () => now });
    };
    async function talk() {
      assistant.send('Hi', mode);
      await assistant.engine.idle();
      return events.filter((e) => e.type === 'settled').at(-1)!;
    }

    beforeEach(async () => {
      now = Date.UTC(2026, 11, 17, 9);
      zeroPrice = '0';
      listAnswer = () => Response.json(zero());
      openRouter = fakeFetch((request) => (request.url.includes('/models') ? listAnswer() : sseResponse([textChunk('Hello.'), finishChunk('stop'), DONE])));
      restart();
      await assistant.setProvider('openrouter');
      await assistant.saveOpenRouterKey(OR_KEY);
      await assistant.openRouterModels();
      await assistant.setOpenRouterModel('vendor/zero');
    });

    it('is checked against a list at most an hour old before a turn, and refused once it has a price', async () => {
      expect(await talk()).toMatchObject({ problem: null });
      now += FREE_CHECK_MS - 1;
      expect(await talk()).toMatchObject({ problem: null });
      expect([lists(), chats()]).toEqual([1, 2]);
      zeroPrice = '0.000001';
      now += 1;
      expect(await talk()).toMatchObject({ problem: 'not-free', returned: { text: 'Hi' } });
      expect([lists(), chats()]).toEqual([2, 2]);
      expect(await talk()).toMatchObject({ problem: 'not-free' });
      expect([lists(), chats()]).toEqual([2, 2]);
    });

    it('is refused at once when the picker’s own list no longer offers it free', async () => {
      zeroPrice = '0.000001';
      await assistant.openRouterModels();
      expect(await talk()).toMatchObject({ problem: 'not-free' });
      expect(chats()).toBe(0);
    });

    it('is checked once after a restart, and sends nothing when the list cannot be had', async () => {
      restart();
      listAnswer = () => new Response('busy', { status: 503 });
      expect(await talk()).toMatchObject({ problem: 'unavailable', returned: { text: 'Hi' } });
      listAnswer = () => Response.json(zero());
      expect(await talk()).toMatchObject({ problem: null });
      expect(await talk()).toMatchObject({ problem: null });
      expect([lists(), chats()]).toEqual([3, 2]);
    });

    it('never costs a list fetch when the id ends in :free', async () => {
      await assistant.setOpenRouterModel('vendor/model:free');
      restart();
      now += 10 * FREE_CHECK_MS;
      expect(await talk()).toMatchObject({ problem: null });
      expect([lists(), chats()]).toEqual([1, 1]);
    });
  });

  it('refuses a key that is not one, an Anthropic key included, and stores none without a keyring', async () => {
    for (const bad of ['', 'short', 'has a space in it', KEY, 42]) expect(await assistant.saveOpenRouterKey(bad)).toEqual({ ok: false, error: 'bad-key' });
    assistant.stop();
    assistant = createAssistant({ ...deps(), openRouter: { key: savedSecret(db.kv, { ...fakeKeyring(), usable: () => false }, OPENROUTER_KEY), baseUrl: 'http://127.0.0.1:1/api/v1', fetch: openRouter.send } });
    expect(await assistant.saveOpenRouterKey(OR_KEY)).toEqual({ ok: false, error: 'no-keyring' });
    expect(db.kv.get(OPENROUTER_KEY)).toBeNull();
    expect((await assistant.removeOpenRouterKey()).openRouter.keySaved).toBe(false);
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
