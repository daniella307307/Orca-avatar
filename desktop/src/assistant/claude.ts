import Anthropic, { APIConnectionError, APIError, APIUserAbortError, CredentialsError } from '@anthropic-ai/sdk';
import type { BetaMessageStreamParams } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { CHAT_MODELS, type ChatModel, type ChatProblem } from '../../../src/platform/contract';
import { joinTexts, ProviderError, type Provider, type ProviderReply, type ProviderRequest } from './provider';

export const DEFAULT_MODEL: ChatModel = CHAT_MODELS[0];

/** Room for adaptive thinking at low effort plus a chat-sized reply. Replies are short by the persona's rules; this is a ceiling, not a target. */
export const MAX_TOKENS = 16_000;

/**
 * Server-side fallback on refusals (`fallbacks: "default"`), and the thinking binding controls
 * (`thinking.block_binding`, which is a 400 without its beta).
 */
export const BETAS = ['server-side-fallback-2026-07-01', 'thinking-binding-controls-2026-08-01'] as const;

/**
 * What the API does with a replayed thinking block whose conversation prefix changed. The app
 * sends `drop_block`: an edited history costs that block's reasoning, not the whole reply, and
 * every drop is logged from `input_transformations`. The smoke script sends `error`, so an edit
 * fails it loudly.
 */
export type PrefixMismatch = 'drop_block' | 'error';

type Params = BetaMessageStreamParams;

/** The request body. Pure: the same prefix and history give the same bytes, which is what preserved thinking and the cache need. */
export function requestParams(model: string, request: ProviderRequest, mismatch: PrefixMismatch = 'drop_block'): Params {
  return {
    model,
    max_tokens: MAX_TOKENS,
    system: [...request.system],
    tools: [...request.tools],
    messages: [...request.messages],
    // Thinking stays on (adaptive, the only accepted form); effort is the lever for latency and cost.
    thinking: { type: 'adaptive', block_binding: { prefix_mismatch_behavior: mismatch } },
    output_config: { effort: 'low' },
    // Automatic caching for the growing conversation tail; the system block carries the prefix's own breakpoint.
    cache_control: { type: 'ephemeral' },
    fallbacks: 'default',
    betas: [...BETAS],
  };
}

/**
 * A reply as it must be sent back. After a mid-output fallback, the thinking, tool calls and other
 * model-internal blocks before the final `fallback` block are left out, the `fallback` blocks stay
 * exactly where they were, and text is kept. Everything after the boundary is kept. Without a
 * fallback this is the content unchanged. (ORCA uses no server tools, so there are no paired
 * server-tool blocks to keep before the boundary.)
 */
export function echoable(content: readonly Anthropic.Beta.BetaContentBlock[]): Anthropic.Beta.BetaContentBlockParam[] {
  const boundary = content.findLastIndex((block) => block.type === 'fallback');
  return content.filter((block, i) => i >= boundary || block.type === 'text' || block.type === 'fallback');
}

/** The SDK error sorted into what the chat tells the person. Branches on the error's type, which mid-stream errors carry too. */
export function problemOf(error: unknown): ChatProblem {
  if (error instanceof ProviderError) return error.problem;
  if (error instanceof APIUserAbortError) return 'stopped';
  if (error instanceof APIConnectionError) return 'offline';
  if (error instanceof CredentialsError) return 'no-credentials';
  if (!(error instanceof APIError)) return 'failed';
  switch (error.type) {
    case 'authentication_error':
    case 'permission_error':
    case 'billing_error':
      return 'auth';
    case 'rate_limit_error':
      return 'rate-limit';
    case 'not_found_error':
      return 'model';
    case 'overloaded_error':
    case 'api_error':
    case 'timeout_error':
      return 'unavailable';
    case 'invalid_request_error':
      return 'rejected';
  }
  if (error.status === 400) return 'rejected';
  if (error.status === 401 || error.status === 403) return 'auth';
  if (error.status === 429) return 'rate-limit';
  if (error.status === 404) return 'model';
  if (error.status !== undefined && error.status >= 500) return 'unavailable';
  return 'failed';
}

/** A log line for a failed request: class, status, type, code and request id. Never the request, the reply or a credential. */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return 'non-error thrown';
  if (!(error instanceof APIError)) return error.name;
  return [error.name, error.status, error.type, error.errorCode, error.requestID && `request ${error.requestID}`].filter(Boolean).join(' ');
}

/** The part of the SDK's message stream the provider uses. */
export interface ReplyStream {
  on(event: 'text', listener: (delta: string, snapshot: string) => void): unknown;
  on(event: 'contentBlock', listener: (block: Anthropic.Beta.BetaContentBlock) => void): unknown;
  finalMessage(): Promise<Anthropic.Beta.BetaMessage>;
}

export type StreamRequest = (params: Params, options: { signal: AbortSignal }) => ReplyStream;

/** Streams through the client's beta namespace, which `fallbacks` and `block_binding` need. */
export const clientStream =
  (client: Anthropic): StreamRequest =>
  (params, options) =>
    client.beta.messages.stream(params, options);

export interface ClaudeProviderOptions {
  readonly model: string;
  readonly stream: StreamRequest;
  readonly mismatch?: PrefixMismatch;
  readonly log?: Pick<Console, 'warn'>;
}

/** Consecutive retries of one request after a stream failure that is not an API error: unparseable tool input, or a dropped connection. */
const STREAM_RETRIES = 2;

export function createClaudeProvider({ model, stream, mismatch = 'drop_block', log = console }: ClaudeProviderOptions): Provider {
  const toReply = (message: Anthropic.Beta.BetaMessage): ProviderReply => {
    const dropped = (message.input_transformations ?? []).filter((t) => t.type === 'thinking_dropped');
    if (dropped.length > 0) log.warn(`[orca] the API dropped ${dropped.length} thinking block(s) from the history: ${[...new Set(dropped.map((t) => t.reason))].join(', ')}`);
    const u = message.usage;
    return {
      content: echoable(message.content),
      stopReason: message.stop_reason,
      usage: { input: u.input_tokens, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, output: u.output_tokens },
      rawUsage: u,
    };
  };

  return {
    async reply(request, { signal, onText }) {
      const params = requestParams(model, request, mismatch);
      for (let failures = 0; ; failures++) {
        const finished: string[] = [];
        const replyStream = stream(params, { signal });
        replyStream.on('text', (_delta, snapshot) => onText(joinTexts([...finished, snapshot])));
        replyStream.on('contentBlock', (block) => {
          if (block.type === 'text') finished.push(block.text);
        });
        try {
          return toReply(await replyStream.finalMessage());
        } catch (error) {
          const retry = !(error instanceof APIError) && !(error instanceof CredentialsError) && !signal.aborted && failures < STREAM_RETRIES;
          log.warn(`[orca] a Claude request failed${retry ? ', retrying' : ''}: ${describeError(error)}`);
          if (!retry) throw new ProviderError(signal.aborted ? 'stopped' : problemOf(error), describeError(error), { cause: error });
          onText('');
        }
      }
    },
  };
}
