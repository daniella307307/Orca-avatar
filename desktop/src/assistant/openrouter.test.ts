// @vitest-environment node
import type Anthropic from '@anthropic-ai/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOpenRouterProvider, FIRST_BYTE_MS, freeModels, IDLE_MS, listFreeModels, OPENROUTER_URL, openRouterUrl, problemForStatus, requestBody, toMessages } from './openrouter';
import { data, DONE, fakeFetch, finishChunk, KEEP_ALIVE, neverAnswers, sseResponse, textChunk, timedResponse } from './openrouterFake';
import { frozenPrefix, PERSONA } from './prompt';
import { ProviderError, type ProviderRequest } from './provider';
import { runTool, type ToolDeps } from './tools';

const KEY = 'sk-or-test-0000-not-a-real-key';
const BASE = 'http://127.0.0.1:1/api/v1';
const prefix = frozenPrefix(PERSONA);

const ask = (messages: Anthropic.Beta.BetaMessageParam[]): ProviderRequest => ({ system: prefix.system, tools: prefix.tools, messages });

describe('the request, translated', () => {
  it('joins the frozen system blocks into one leading system message, and keeps each context note as a system message in its place', () => {
    const messages = toMessages(
      ask([
        { role: 'user', content: [{ type: 'text', text: 'Hi' }] },
        { role: 'system', content: 'Local time: 10:00.' },
      ]),
    );
    expect(messages[0]).toEqual({ role: 'system', content: prefix.system.map((b) => b.text.trim()).join('\n\n') });
    expect(messages.slice(1)).toEqual([
      { role: 'user', content: 'Hi' },
      { role: 'system', content: 'Local time: 10:00.' },
    ]);
  });

  it('turns tool calls into tool_calls and results into tool messages, and drops thinking', () => {
    const messages = toMessages(
      ask([
        { role: 'user', content: 'Try on the handbag' },
        {
          role: 'assistant',
          content: [
            { type: 'thinking', thinking: 'they want it', signature: 's' },
            { type: 'text', text: 'Okay.' },
            { type: 'tool_use', id: 'call_1', name: 'try_item', input: { item: 'Mini handbag' } },
          ],
        },
        { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'call_1', content: '{"ok":true}' }] },
        { role: 'assistant', content: [{ type: 'text', text: 'Wearing it.' }] },
      ]),
    ).slice(1);
    expect(messages).toEqual([
      { role: 'user', content: 'Try on the handbag' },
      { role: 'assistant', content: 'Okay.', tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'try_item', arguments: '{"item":"Mini handbag"}' } }] },
      { role: 'tool', tool_call_id: 'call_1', content: '{"ok":true}' },
      { role: 'assistant', content: 'Wearing it.' },
    ]);
    expect(JSON.stringify(messages)).not.toContain('they want it');
  });

  it('sends an assistant turn that only called tools with empty text, and an empty reply as empty text', () => {
    const messages = toMessages(
      ask([
        { role: 'user', content: 'What reminders do I have?' },
        {
          role: 'assistant',
          content: [
            { type: 'tool_use', id: 'a', name: 'list_reminders', input: {} },
            { type: 'tool_use', id: 'b', name: 'end_focus', input: {} },
          ],
        },
        {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: 'a', content: [{ type: 'text', text: '[]' }] },
            { type: 'tool_result', tool_use_id: 'b', content: '{"ended":false}', is_error: true },
          ],
        },
        { role: 'assistant', content: [] },
      ]),
    ).slice(1);
    expect(messages).toEqual([
      { role: 'user', content: 'What reminders do I have?' },
      {
        role: 'assistant',
        content: '',
        tool_calls: [
          { id: 'a', type: 'function', function: { name: 'list_reminders', arguments: '{}' } },
          { id: 'b', type: 'function', function: { name: 'end_focus', arguments: '{}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'a', content: '[]' },
      { role: 'tool', tool_call_id: 'b', content: '{"ended":false}' },
      { role: 'assistant', content: '' },
    ]);
  });

  it('sends arguments that were not JSON back exactly as they came', () => {
    const [, , call] = toMessages(ask([{ role: 'user', content: 'x' }, { role: 'assistant', content: [{ type: 'tool_use', id: 'c', name: 'try_item', input: '{"item": "Mini' }] }]));
    expect(call).toMatchObject({ tool_calls: [{ function: { arguments: '{"item": "Mini' } }] });
  });

  it('declares every tool as a function, streams, and carries nothing about the person', () => {
    const body = requestBody('vendor/model:free', ask([{ role: 'user', content: 'Hi' }]));
    expect(body.model).toBe('vendor/model:free');
    expect(body.stream).toBe(true);
    expect(body.tools.map((t) => t.function.name)).toEqual(prefix.tools.map((t) => t.name));
    expect(body.tools[0]).toEqual({ type: 'function', function: { name: prefix.tools[0]!.name, description: prefix.tools[0]!.description, parameters: prefix.tools[0]!.input_schema } });
    expect(Object.keys(body).sort()).toEqual(['messages', 'model', 'stream', 'tools']);
  });
});

/** A provider whose every request is answered with this SSE body. */
const replying = (pieces: readonly string[]) => {
  const fake = fakeFetch(() => sseResponse(pieces));
  return { ...fake, provider: createOpenRouterProvider({ model: 'vendor/model:free', key: KEY, baseUrl: BASE, fetch: fake.send, log: { warn: () => {} } }) };
};
const run = (provider: ReturnType<typeof replying>['provider'], signal = new AbortController().signal, onText: (t: string) => void = () => {}) =>
  provider.reply(ask([{ role: 'user', content: 'Hi' }]), { signal, onText });

describe('the streamed reply', () => {
  it('posts to the chat endpoint with the key, the ORCA title and no referer', async () => {
    const { provider, requests } = replying([textChunk('Hi!'), finishChunk('stop'), DONE]);
    await run(provider);
    expect(requests[0]!.url).toBe(`${BASE}/chat/completions`);
    expect(requests[0]!.method).toBe('POST');
    expect(requests[0]!.headers).toEqual({ authorization: `Bearer ${KEY}`, 'content-type': 'application/json', 'x-openrouter-title': 'ORCA' });
    expect(requests[0]!.body).not.toHaveProperty('user');
  });

  it('skips keep-alive lines, joins text as it streams, and ends at [DONE]', async () => {
    const seen: string[] = [];
    const { provider } = replying([': OPENROUTER PROCESSING\n\n', textChunk('Hello'), ': OPENROUTER PROCESSING\n\n', textChunk(' there.'), finishChunk('stop', { prompt_tokens: 120, completion_tokens: 4 }), DONE, textChunk('never read')]);
    const reply = await run(provider, undefined, (t) => seen.push(t));
    expect(seen).toEqual(['Hello', 'Hello there.']);
    expect(reply.content).toEqual([{ type: 'text', text: 'Hello there.' }]);
    expect(reply.stopReason).toBe('end_turn');
    expect(reply.usage).toEqual({ input: 120, cacheRead: 0, cacheWrite: 0, output: 4 });
    expect(reply.rawUsage).toEqual({ prompt_tokens: 120, completion_tokens: 4 });
  });

  it('joins tool-call argument chunks by index, split mid-string and across reads, for two calls', async () => {
    const call = (index: number, part: Record<string, unknown>) => data({ choices: [{ index: 0, delta: { tool_calls: [{ index, ...part }] }, finish_reason: null }] });
    const stream = [
      textChunk('Okay.'),
      call(0, { id: 'call_a', type: 'function', function: { name: 'try_item', arguments: '' } }),
      call(1, { id: 'call_b', type: 'function', function: { name: 'set_mode', arguments: '{"mo' } }),
      call(0, { function: { arguments: '{"item": "Mini ha' } }),
      call(1, { function: { arguments: 'de": "coding"}' } }),
      call(0, { function: { arguments: 'ndbag"}' } }),
      finishChunk('tool_calls'),
      DONE,
    ].join('');
    // Cut the whole body into 7-byte reads, so lines and JSON strings break anywhere.
    const pieces = stream.match(/[\s\S]{1,7}/g)!;
    const { provider } = replying(pieces);
    const reply = await run(provider);
    expect(reply.stopReason).toBe('tool_use');
    expect(reply.content).toEqual([
      { type: 'text', text: 'Okay.' },
      { type: 'tool_use', id: 'call_a', name: 'try_item', input: { item: 'Mini handbag' } },
      { type: 'tool_use', id: 'call_b', name: 'set_mode', input: { mode: 'coding' } },
    ]);
  });

  it('runs calls that arrive with finish reason stop, and reads CRLF lines', async () => {
    const { provider } = replying([data({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'c', function: { name: 'list_reminders', arguments: '' } }] } }] }).replace(/\n/g, '\r\n'), finishChunk('stop'), DONE]);
    const reply = await run(provider);
    expect(reply.stopReason).toBe('tool_use');
    expect(reply.content).toEqual([{ type: 'tool_use', id: 'c', name: 'list_reminders', input: {} }]);
  });

  it('keeps arguments that are not JSON as the raw text, which her tools answer as invalid input', async () => {
    const { provider } = replying([data({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'c', function: { name: 'try_item', arguments: '{"item": Mini' } }] } }] }), finishChunk('tool_calls'), DONE]);
    const reply = await run(provider);
    const call = reply.content[0] as Anthropic.Beta.BetaToolUseBlockParam;
    expect(call.input).toBe('{"item": Mini');
    const { result } = runTool(call, {} as ToolDeps);
    expect(result).toEqual({ type: 'tool_result', tool_use_id: 'c', content: JSON.stringify({ INVALID_JSON: JSON.stringify('{"item": Mini') }), is_error: true });
  });

  it('maps the finish reasons it knows', async () => {
    for (const [finish, stop] of [
      ['length', 'max_tokens'],
      ['content_filter', 'refusal'],
      ['stop', 'end_turn'],
    ] as const) {
      const { provider } = replying([textChunk('x'), finishChunk(finish), DONE]);
      expect((await run(provider)).stopReason).toBe(stop);
    }
  });

  it('gives an empty reply as no content', async () => {
    const { provider } = replying([finishChunk('stop'), DONE]);
    expect((await run(provider)).content).toEqual([]);
  });

  it('ends the turn on an error mid-stream, sorted by its code', async () => {
    const midStream = (code: unknown) => replying([textChunk('Partly'), data({ error: { code, message: 'Provider returned error' }, choices: [{ index: 0, delta: {}, finish_reason: 'error' }] }), DONE]).provider;
    await expect(run(midStream(429))).rejects.toMatchObject({ problem: 'rate-limit' });
    await expect(run(midStream(502))).rejects.toMatchObject({ problem: 'unavailable' });
    await expect(run(midStream('server_error'))).rejects.toMatchObject({ problem: 'unavailable' });
  });

  it('ends the turn when the stream finishes with an error and no error message', async () => {
    const { provider } = replying([textChunk('Partly'), finishChunk('error'), DONE]);
    await expect(run(provider)).rejects.toMatchObject({ problem: 'unavailable' });
  });

  it('says the request failed when the stream stops without an ending', async () => {
    await expect(run(replying([textChunk('Partly')]).provider)).rejects.toMatchObject({ problem: 'failed' });
  });

  it('stops when the turn is stopped mid-stream', async () => {
    const controller = new AbortController();
    const fake = fakeFetch((_request, _i, signal) => sseResponse([textChunk('Half a')], { hang: true, signal }));
    const provider = createOpenRouterProvider({ model: 'm', key: KEY, baseUrl: BASE, fetch: fake.send, log: { warn: () => {} } });
    const reply = run(provider, controller.signal, () => controller.abort());
    await expect(reply).rejects.toBeInstanceOf(ProviderError);
    await expect(reply).rejects.toMatchObject({ problem: 'stopped' });
  });

  it('stops before sending when already stopped', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(run(replying([DONE]).provider, controller.signal)).rejects.toMatchObject({ problem: 'stopped' });
  });
});

describe('a model that stalls', () => {
  afterEach(() => void vi.useRealTimers());

  const answering = (answer: (signal: AbortSignal | undefined) => Response | Promise<Response>) => {
    vi.useFakeTimers();
    const warn = vi.fn();
    const fake = fakeFetch((_request, _i, signal) => answer(signal));
    const provider = createOpenRouterProvider({ model: 'vendor/model:free', key: KEY, baseUrl: BASE, fetch: fake.send, log: { warn } });
    const seen: string[] = [];
    const reply = run(provider, undefined, (t) => seen.push(t));
    reply.catch(() => {});
    return { reply, seen, warn };
  };
  /** Whether the reply has settled after `ms` of fake time. */
  const settledAfter = async (reply: Promise<unknown>, ms: number) => {
    let settled = false;
    void reply.then(
      () => (settled = true),
      () => (settled = true),
    );
    await vi.advanceTimersByTimeAsync(ms);
    return settled;
  };

  it('ends the turn as unavailable when only keep-alives come, however many', async () => {
    const keepAlives = Array.from({ length: 100 }, () => [10_000, KEEP_ALIVE]).flat();
    const { reply, warn } = answering((signal) => timedResponse(keepAlives, signal));
    expect(await settledAfter(reply, IDLE_MS - 1)).toBe(false);
    expect(await settledAfter(reply, 1)).toBe(true);
    await expect(reply).rejects.toMatchObject({ problem: 'unavailable' });
    expect(JSON.stringify(warn.mock.calls)).toContain(`sent nothing for ${IDLE_MS / 1000} s`);
  });

  it('ends the turn as unavailable when the reply stops partway, keep-alives or not', async () => {
    const { reply, seen } = answering((signal) => timedResponse([textChunk('I was saying'), 5_000, KEEP_ALIVE, 30_000, KEEP_ALIVE], signal));
    expect(await settledAfter(reply, IDLE_MS - 1)).toBe(false);
    expect(await settledAfter(reply, 1)).toBe(true);
    await expect(reply).rejects.toMatchObject({ problem: 'unavailable' });
    expect(seen).toEqual(['I was saying']);
  });

  it('waits as long as data keeps coming, however slowly in all', async () => {
    const slow = [KEEP_ALIVE, IDLE_MS - 1_000, textChunk('Slow'), IDLE_MS - 1_000, textChunk(' but'), IDLE_MS - 1_000, textChunk(' there.'), finishChunk('stop'), DONE];
    const { reply } = answering((signal) => timedResponse(slow, signal));
    expect(await settledAfter(reply, 3 * IDLE_MS)).toBe(true);
    await expect(reply).resolves.toMatchObject({ content: [{ type: 'text', text: 'Slow but there.' }] });
  });

  it('ends the turn as unavailable when not one byte comes back', async () => {
    const { reply, warn } = answering(neverAnswers);
    expect(await settledAfter(reply, FIRST_BYTE_MS - 1)).toBe(false);
    expect(await settledAfter(reply, 1)).toBe(true);
    await expect(reply).rejects.toMatchObject({ problem: 'unavailable' });
    expect(JSON.stringify(warn.mock.calls)).toContain(`answered nothing for ${FIRST_BYTE_MS / 1000} s`);
  });

  it('still stops at once when the turn is stopped while it waits', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const fake = fakeFetch((_request, _i, signal) => neverAnswers(signal));
    const provider = createOpenRouterProvider({ model: 'm', key: KEY, baseUrl: BASE, fetch: fake.send, log: { warn: () => {} } });
    const reply = run(provider, controller.signal);
    reply.catch(() => {});
    await vi.advanceTimersByTimeAsync(1_000);
    controller.abort();
    await expect(reply).rejects.toMatchObject({ problem: 'stopped' });
  });
});

describe('errors', () => {
  it('sorts each status into what the chat says', () => {
    expect(problemForStatus(400)).toBe('rejected');
    expect(problemForStatus(401)).toBe('auth');
    expect(problemForStatus(403)).toBe('auth');
    expect(problemForStatus(402)).toBe('rate-limit');
    expect(problemForStatus(429)).toBe('rate-limit');
    expect(problemForStatus(404)).toBe('model');
    expect(problemForStatus(502)).toBe('unavailable');
    expect(problemForStatus(503)).toBe('unavailable');
    expect(problemForStatus(418)).toBe('failed');
  });

  it('turns an error answer into its problem, and logs its status and code but never the key or the message', async () => {
    const warn = vi.fn();
    for (const [status, problem] of [
      [401, 'auth'],
      [402, 'rate-limit'],
      [429, 'rate-limit'],
      [503, 'unavailable'],
    ] as const) {
      const fake = fakeFetch(() => new Response(JSON.stringify({ error: { code: status, message: 'Secret detail about Hi' } }), { status }));
      const provider = createOpenRouterProvider({ model: 'm', key: KEY, baseUrl: BASE, fetch: fake.send, log: { warn } });
      await expect(run(provider)).rejects.toMatchObject({ problem });
    }
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain('OpenRouter HTTP 429 code 429');
    expect(logged).not.toContain(KEY);
    expect(logged).not.toContain('Secret detail');
  });

  it('is offline when the connection fails', async () => {
    const fake = fakeFetch(() => {
      throw new TypeError('fetch failed');
    });
    const provider = createOpenRouterProvider({ model: 'm', key: KEY, baseUrl: BASE, fetch: fake.send, log: { warn: () => {} } });
    await expect(run(provider)).rejects.toMatchObject({ problem: 'offline' });
  });
});

describe('the free model list', () => {
  const answer = {
    data: [
      { id: 'vendor/zeta:free', name: 'Zeta (free)', pricing: { prompt: '0', completion: '0' } },
      { id: 'vendor/alpha', name: 'Alpha', pricing: { prompt: '0', completion: '0' } },
      { id: 'vendor/paid', name: 'Paid', pricing: { prompt: '0.000001', completion: '0.000002' } },
      { id: 'vendor/half', name: 'Half', pricing: { prompt: '0', completion: '0.000002' } },
      { id: 'openrouter/auto', name: 'Auto router', pricing: { prompt: '-1', completion: '-1' } },
      { id: 'vendor/unnamed:free', pricing: {} },
      { name: 'No id', pricing: { prompt: '0', completion: '0' } },
      'not a model',
    ],
  };

  it('keeps only free models, by name, a :free id or a zero price for both', () => {
    expect(freeModels(answer)).toEqual([
      { id: 'vendor/alpha', name: 'Alpha' },
      { id: 'vendor/unnamed:free', name: 'vendor/unnamed:free' },
      { id: 'vendor/zeta:free', name: 'Zeta (free)' },
    ]);
    expect(freeModels(null)).toEqual([]);
    expect(freeModels({ data: 'nope' })).toEqual([]);
  });

  it('asks for models that take tools, without the key', async () => {
    const fake = fakeFetch(() => Response.json(answer));
    const listed = await listFreeModels({ baseUrl: BASE, fetch: fake.send });
    expect(listed).toMatchObject({ ok: true, models: [{ id: 'vendor/alpha' }, { id: 'vendor/unnamed:free' }, { id: 'vendor/zeta:free' }] });
    expect(fake.requests[0]!.url).toBe(`${BASE}/models?supported_parameters=tools`);
    expect(fake.requests[0]!.headers).toEqual({ 'x-openrouter-title': 'ORCA' });
  });

  it('says why when there is no list', async () => {
    const failing = (respond: () => Response) => listFreeModels({ baseUrl: BASE, fetch: fakeFetch(respond).send });
    expect(
      await failing(() => {
        throw new TypeError('fetch failed');
      }),
    ).toEqual({ ok: false, problem: 'offline' });
    expect(await failing(() => new Response('', { status: 503 }))).toEqual({ ok: false, problem: 'unavailable' });
    expect(await failing(() => new Response('not json', { status: 200 }))).toEqual({ ok: false, problem: 'failed' });
  });
});

it('reaches the real host unless the e2e points it at its fake', () => {
  expect(openRouterUrl({})).toBe(OPENROUTER_URL);
  expect(OPENROUTER_URL).toBe('https://openrouter.ai/api/v1');
  expect(openRouterUrl({ ORCA_E2E_OPENROUTER_URL: 'http://127.0.0.1:9/api/v1' })).toBe('http://127.0.0.1:9/api/v1');
  expect(openRouterUrl({ ORCA_E2E_OPENROUTER_URL: 'http://localhost:9/api/v1' })).toBe('http://localhost:9/api/v1');
});

it('never lets the environment send the key and the chat to another host', () => {
  for (const elsewhere of ['https://evil.example/api/v1', 'http://10.0.0.5:9/api/v1', 'http://127.0.0.1.evil.example/api/v1', 'not a url']) {
    expect(openRouterUrl({ ORCA_E2E_OPENROUTER_URL: elsewhere })).toBe(OPENROUTER_URL);
  }
});
