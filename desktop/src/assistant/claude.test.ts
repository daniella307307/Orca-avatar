// @vitest-environment node
import type Anthropic from '@anthropic-ai/sdk';
import { AnthropicError, APIConnectionError, APIError, APIUserAbortError, AuthenticationError, CredentialsError, NotFoundError, OverloadedError, RateLimitError } from '@anthropic-ai/sdk';
import { describe, expect, it, vi } from 'vitest';
import { BETAS, createClaudeProvider, echoable, problemOf, requestParams, type ReplyStream, type StreamRequest } from './claude';
import { frozenPrefix, PERSONA } from './prompt';
import { ProviderError, type ProviderRequest } from './provider';

const prefix = frozenPrefix(PERSONA);
const request: ProviderRequest = {
  system: prefix.system,
  tools: prefix.tools,
  messages: [
    { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
    { role: 'system', content: 'Local time: ...' },
  ],
};

describe('the request body', () => {
  const params = requestParams('claude-opus-5-5', request);

  it('keeps thinking on at low effort, with refusal fallbacks and the binding control', () => {
    expect(params).toMatchObject({
      model: 'claude-opus-5-5',
      thinking: { type: 'adaptive', block_binding: { prefix_mismatch_behavior: 'drop_block' } },
      output_config: { effort: 'low' },
      fallbacks: 'default',
      betas: [...BETAS],
    });
    expect(params).not.toHaveProperty('tool_choice');
    expect(params).not.toHaveProperty('temperature');
    expect(params.max_tokens).toBeGreaterThanOrEqual(8000);
    expect(requestParams('m', request, 'error').thinking).toEqual({ type: 'adaptive', block_binding: { prefix_mismatch_behavior: 'error' } });
  });

  it('marks the end of the system prompt for caching, and the conversation tail with top-level caching', () => {
    expect(params.cache_control).toEqual({ type: 'ephemeral' });
    const system = params.system as Anthropic.Beta.BetaTextBlockParam[];
    expect(system.at(-1)!.cache_control).toEqual({ type: 'ephemeral' });
    // Explicit markers: one. Automatic caching takes a second of the four slots.
    expect(JSON.stringify(params).match(/"cache_control"/g)).toHaveLength(2);
  });

  it('is the same bytes for the same conversation', () => {
    expect(JSON.stringify(requestParams('claude-opus-5-5', request))).toBe(JSON.stringify(params));
  });
});

describe('sending a reply back', () => {
  const fallback = { type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-opus-4-8' }, trigger: { type: 'refusal' } } as unknown as Anthropic.Beta.BetaContentBlock;
  const think = (n: number) => ({ type: 'thinking', thinking: '', signature: `s${n}` }) as Anthropic.Beta.BetaContentBlock;
  const say = (t: string) => ({ type: 'text', text: t, citations: null }) as Anthropic.Beta.BetaContentBlock;
  const call = { type: 'tool_use', id: 'toolu_1', name: 'list_reminders', input: {} } as Anthropic.Beta.BetaContentBlock;

  it('is unchanged without a fallback', () => {
    const content = [think(1), say('Hi'), call];
    expect(echoable(content)).toEqual(content);
  });

  it('leaves out thinking and tool calls before the final fallback block, which stays in place', () => {
    expect(echoable([think(1), say('Partial'), call, fallback, think(2), say('Rest')])).toEqual([say('Partial'), fallback, think(2), say('Rest')]);
    expect(echoable([think(1), fallback, think(2), fallback, think(3), say('Done')])).toEqual([fallback, fallback, think(3), say('Done')]);
  });
});

describe('errors as the chat words them', () => {
  const body = (type: string) => ({ type: 'error', error: { type, message: 'x' } });
  const headers = new Headers();

  it.each([
    ['a stop', new APIUserAbortError(), 'stopped'],
    ['no network', new APIConnectionError({ message: 'fetch failed' }), 'offline'],
    ['no credentials', new CredentialsError('none'), 'no-credentials'],
    ['a bad key', new AuthenticationError(401, body('authentication_error'), undefined, headers), 'auth'],
    ['a rate limit', new RateLimitError(429, body('rate_limit_error'), undefined, headers), 'rate-limit'],
    ['an unknown model', new NotFoundError(404, body('not_found_error'), undefined, headers), 'model'],
    ['an overload', new OverloadedError(529, body('overloaded_error'), undefined, headers), 'unavailable'],
    ['an overload mid-stream', new APIError(undefined, body('overloaded_error'), undefined, undefined), 'unavailable'],
    ['a bad request', new APIError(400, body('invalid_request_error'), undefined, headers), 'rejected'],
    ['anything else', new TypeError('boom'), 'failed'],
  ])('%s', (_label, error, problem) => {
    expect(problemOf(error)).toBe(problem);
  });
});

/** A message stream that plays back text deltas, then ends as told. */
function fakeStream(texts: readonly string[], end: Anthropic.Beta.BetaMessage | Error): ReplyStream {
  const listeners: { text: ((d: string, s: string) => void)[]; contentBlock: ((b: Anthropic.Beta.BetaContentBlock) => void)[] } = { text: [], contentBlock: [] };
  const stream = {
    on(event: 'text' | 'contentBlock', listener: never) {
      (listeners[event] as unknown[]).push(listener);
      return stream;
    },
    async finalMessage() {
      await Promise.resolve();
      for (const t of texts) {
        let snapshot = '';
        for (const word of t.split(/(?<= )/)) {
          snapshot += word;
          for (const l of listeners.text) l(word, snapshot);
        }
        for (const l of listeners.contentBlock) l({ type: 'text', text: t, citations: null } as Anthropic.Beta.BetaContentBlock);
      }
      if (end instanceof Error) throw end;
      return end;
    },
  };
  return stream as ReplyStream;
}

const message = (over: Partial<Anthropic.Beta.BetaMessage> = {}): Anthropic.Beta.BetaMessage =>
  ({
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    content: [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'text', text: 'One.', citations: null }, { type: 'text', text: 'Two.', citations: null }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    input_transformations: [],
    usage: { input_tokens: 12, cache_read_input_tokens: 3400, cache_creation_input_tokens: 25, output_tokens: 80 },
    ...over,
  }) as unknown as Anthropic.Beta.BetaMessage;

describe('the Claude provider', () => {
  const quiet = { warn: vi.fn() };
  const run = (stream: StreamRequest, onText = vi.fn()) => createClaudeProvider({ model: 'claude-opus-5-5', stream, log: quiet }).reply(request, { signal: new AbortController().signal, onText });

  it('streams the reply text whole, block by block, and returns the message and its usage', async () => {
    const onText = vi.fn();
    const stream = vi.fn<StreamRequest>(() => fakeStream(['One.', 'Two.'], message()));
    const reply = await run(stream, onText);
    expect(stream).toHaveBeenCalledWith(requestParams('claude-opus-5-5', request), expect.objectContaining({ signal: expect.any(AbortSignal) }));
    expect(onText).toHaveBeenLastCalledWith('One.\n\nTwo.');
    expect(reply).toMatchObject({ stopReason: 'end_turn', usage: { input: 12, cacheRead: 3400, cacheWrite: 25, output: 80 } });
    expect(reply.content[0]).toEqual({ type: 'thinking', thinking: '', signature: 'sig' });
  });

  it('retries a reply whose tool input could not be parsed, and starts the text again', async () => {
    const onText = vi.fn();
    const parse = new AnthropicError('Unable to parse tool parameter JSON from model.');
    const stream = vi.fn<StreamRequest>().mockReturnValueOnce(fakeStream(['Partial'], parse)).mockReturnValueOnce(fakeStream(['One.', 'Two.'], message()));
    await run(stream, onText);
    expect(stream).toHaveBeenCalledTimes(2);
    expect(onText.mock.calls.map(([t]) => t)).toContain('');
  });

  it('gives up after two retries in a row', async () => {
    const stream = vi.fn<StreamRequest>(() => fakeStream([], new AnthropicError('Unable to parse tool parameter JSON from model.')));
    await expect(run(stream)).rejects.toMatchObject({ problem: 'failed' });
    expect(stream).toHaveBeenCalledTimes(3);
  });

  it('does not retry API errors: the SDK already did', async () => {
    const stream = vi.fn<StreamRequest>(() => fakeStream([], new RateLimitError(429, { type: 'error', error: { type: 'rate_limit_error' } }, undefined, new Headers())));
    const failure = run(stream);
    await expect(failure).rejects.toBeInstanceOf(ProviderError);
    await expect(failure).rejects.toMatchObject({ problem: 'rate-limit' });
    expect(stream).toHaveBeenCalledTimes(1);
  });

  it('logs thinking blocks the API dropped from the history', async () => {
    quiet.warn.mockClear();
    const dropped = message({ input_transformations: [{ type: 'thinking_dropped', path: 'messages.2.content.0', reason: 'prefix_binding_mismatch' }] as never });
    await run(() => fakeStream(['One.'], dropped));
    expect(quiet.warn).toHaveBeenCalledWith(expect.stringContaining('dropped 1 thinking block(s) from the history: prefix_binding_mismatch'));
  });
});
