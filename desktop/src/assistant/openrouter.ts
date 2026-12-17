import { randomUUID } from 'node:crypto';
import type Anthropic from '@anthropic-ai/sdk';
import type { ChatProblem, OpenRouterModel, OpenRouterModelsResult } from '../../../src/platform/contract';
import type { Usage } from './history';
import { joinTexts, ProviderError, type Provider, type ProviderReply, type ProviderRequest } from './provider';

export const OPENROUTER_URL = 'https://openrouter.ai/api/v1';

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

/**
 * The API's base URL. `ORCA_E2E_OPENROUTER_URL` points the e2e at a local fake, so no test reaches the real host.
 * Only a fake on this computer is accepted, so the environment can never send the key and the chat elsewhere.
 */
export function openRouterUrl(env: Readonly<Record<string, string | undefined>>): string {
  const fake = env['ORCA_E2E_OPENROUTER_URL'];
  if (!fake) return OPENROUTER_URL;
  try {
    const url = new URL(fake);
    if (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname)) return fake;
  } catch {
    return OPENROUTER_URL;
  }
  return OPENROUTER_URL;
}

/** Attribution OpenRouter accepts. ORCA names itself and nothing else: no referer, no user field. */
const TITLE_HEADER = { 'X-OpenRouter-Title': 'ORCA' } as const;

type Block = Anthropic.Beta.BetaContentBlockParam;

interface ToolCall {
  readonly id: string;
  readonly type: 'function';
  readonly function: { readonly name: string; readonly arguments: string };
}

export type ChatMessage =
  | { readonly role: 'system' | 'user'; readonly content: string }
  | { readonly role: 'assistant'; readonly content: string; readonly tool_calls?: readonly ToolCall[] }
  | { readonly role: 'tool'; readonly tool_call_id: string; readonly content: string };

interface FunctionTool {
  readonly type: 'function';
  readonly function: { readonly name: string; readonly description?: string; readonly parameters: unknown };
}

export interface ChatBody {
  readonly model: string;
  readonly messages: readonly ChatMessage[];
  readonly tools: readonly FunctionTool[];
  readonly stream: true;
}

const textOf = (content: string | readonly { readonly type: string; readonly text?: string }[] | undefined): string =>
  typeof content === 'string' ? content : joinTexts((content ?? []).flatMap((b) => (b.type === 'text' && b.text !== undefined ? [b.text] : [])));

/** A stored tool input as arguments. A string is arguments that were not JSON, sent back exactly as they came. */
const argumentsOf = (input: unknown): string => (typeof input === 'string' ? input : JSON.stringify(input ?? {}));

function translate(message: Anthropic.Beta.BetaMessageParam): ChatMessage[] {
  if (message.role === 'system') return [{ role: 'system', content: textOf(message.content) }];
  const blocks: readonly Block[] = typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : message.content;
  const text = textOf(blocks);
  if (message.role === 'assistant') {
    const calls = blocks.flatMap((b): ToolCall[] => (b.type === 'tool_use' ? [{ id: b.id, type: 'function', function: { name: b.name, arguments: argumentsOf(b.input) } }] : []));
    return [{ role: 'assistant', content: text, ...(calls.length > 0 ? { tool_calls: calls } : {}) }];
  }
  const results = blocks.flatMap((b): ChatMessage[] => (b.type === 'tool_result' ? [{ role: 'tool', tool_call_id: b.tool_use_id, content: textOf(b.content) }] : []));
  return text ? [...results, { role: 'user', content: text }] : results;
}

/** The Anthropic-shaped request as OpenAI-style messages. Thinking and fallback blocks are dropped; everything else keeps its place. */
export function toMessages(request: ProviderRequest): ChatMessage[] {
  const system = joinTexts(request.system.map((b) => b.text));
  return [...(system ? [{ role: 'system' as const, content: system }] : []), ...request.messages.flatMap(translate)];
}

export const toTools = (tools: ProviderRequest['tools']): FunctionTool[] =>
  tools.map((t) => ({ type: 'function', function: { name: t.name, ...(t.description === undefined ? {} : { description: t.description }), parameters: t.input_schema } }));

export const requestBody = (model: string, request: ProviderRequest): ChatBody => ({ model, messages: toMessages(request), tools: toTools(request.tools), stream: true });

/** What a status means to the person. 402 and 429 are both the free limit for someone on free models. */
export function problemForStatus(status: number): ChatProblem {
  if (status === 400) return 'rejected';
  if (status === 401 || status === 403) return 'auth';
  if (status === 402 || status === 429) return 'rate-limit';
  if (status === 404) return 'model';
  if (status >= 500) return 'unavailable';
  return 'failed';
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** An error body's code, for the log. Never its message, which may quote the request. */
const codeOf = (body: unknown): string => {
  const code = isRecord(body) && isRecord(body['error']) ? body['error']['code'] : undefined;
  return typeof code === 'string' || typeof code === 'number' ? ` code ${code}` : '';
};

interface PendingCall {
  id: string;
  name: string;
  args: string;
}

/** The reply as it streams in: text, tool calls by their index, and how it ended. */
interface Gathered {
  text: string;
  readonly calls: Map<number, PendingCall>;
  finish: string | null;
  usage: unknown;
}

const string = (v: unknown): string => (typeof v === 'string' ? v : '');

function gather(into: Gathered, chunk: unknown): void {
  if (!isRecord(chunk)) return;
  if (isRecord(chunk['error'])) {
    const code = chunk['error']['code'];
    throw new ProviderError(typeof code === 'number' ? problemForStatus(code) : 'unavailable', `OpenRouter error mid-stream${codeOf(chunk)}`);
  }
  if (isRecord(chunk['usage'])) into.usage = chunk['usage'];
  const choice: unknown = Array.isArray(chunk['choices']) ? chunk['choices'][0] : undefined;
  if (!isRecord(choice)) return;
  if (typeof choice['finish_reason'] === 'string') into.finish = choice['finish_reason'];
  const delta = choice['delta'];
  if (!isRecord(delta)) return;
  into.text += string(delta['content']);
  for (const part of Array.isArray(delta['tool_calls']) ? delta['tool_calls'] : []) {
    if (!isRecord(part)) continue;
    const index = typeof part['index'] === 'number' ? part['index'] : into.calls.size;
    const call = into.calls.get(index) ?? { id: '', name: '', args: '' };
    const fn = isRecord(part['function']) ? part['function'] : {};
    call.id ||= string(part['id']);
    call.name ||= string(fn['name']);
    call.args += string(fn['arguments']);
    into.calls.set(index, call);
  }
}

/** Arguments as a tool input: an object when they parse to one, else the raw string, which every tool refuses as invalid input. */
function inputOf(args: string): unknown {
  if (!args.trim()) return {};
  try {
    const parsed: unknown = JSON.parse(args);
    return isRecord(parsed) ? parsed : args;
  } catch {
    return args;
  }
}

const STOP_REASONS: Readonly<Record<string, Anthropic.Beta.BetaStopReason>> = { tool_calls: 'tool_use', stop: 'end_turn', length: 'max_tokens', content_filter: 'refusal' };

function usageOf(raw: unknown): Usage {
  if (!isRecord(raw)) return { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
  const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const cached = isRecord(raw['prompt_tokens_details']) ? count(raw['prompt_tokens_details']['cached_tokens']) : 0;
  return { input: Math.max(0, count(raw['prompt_tokens']) - cached), cacheRead: cached, cacheWrite: 0, output: count(raw['completion_tokens']) };
}

function reply(gathered: Gathered): ProviderReply {
  if (gathered.finish === 'error') throw new ProviderError('unavailable', 'OpenRouter ended the reply with an error');
  const calls = [...gathered.calls.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, c]): Anthropic.Beta.BetaToolUseBlockParam => ({ type: 'tool_use', id: c.id || `call_${randomUUID()}`, name: c.name, input: inputOf(c.args) }));
  const content: Block[] = [...(gathered.text.trim() ? [{ type: 'text' as const, text: gathered.text }] : []), ...calls];
  const mapped = gathered.finish === null ? 'end_turn' : (STOP_REASONS[gathered.finish] ?? 'end_turn');
  // Some models end a reply that calls tools with `stop`: the calls still run, so none is stored without its result.
  const stopReason = calls.length > 0 && mapped === 'end_turn' ? 'tool_use' : mapped;
  return { content, stopReason, usage: usageOf(gathered.usage), rawUsage: gathered.usage ?? null };
}

/** Each `data:` payload of an SSE body, in order. Comment lines (keep-alives) and other fields are skipped. */
export async function* dataLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let pending = '';
  for await (const bytes of body) {
    const lines = (pending + decoder.decode(bytes, { stream: true })).split(/\r?\n/);
    pending = lines.pop() ?? '';
    for (const line of lines) if (line.startsWith('data:')) yield line.slice(5).replace(/^ /, '');
  }
  const last = pending + decoder.decode();
  if (last.startsWith('data:')) yield last.slice(5).replace(/^ /, '');
}

export type Fetch = typeof fetch;

export interface OpenRouterProviderOptions {
  readonly model: string;
  readonly key: string;
  readonly baseUrl: string;
  readonly fetch?: Fetch;
  readonly log?: Pick<Console, 'warn'>;
}

/** The longest wait for OpenRouter to answer at all. It sends keep-alives while the model starts, so its answer comes before the model's first word: this long with none is a dead connection or a stuck host. */
export const FIRST_BYTE_MS = 45_000;

/** The longest wait between two `data:` lines, keep-alives not counted: past a busy free model's slow start, and short of leaving her stuck. */
export const IDLE_MS = 90_000;

/** A wait that gives up: aborts the request once nothing has come for the time it was last armed with. */
interface Deadline {
  readonly signal: AbortSignal;
  /** What it last waited for, once it gave up. */
  readonly expired: string | null;
  arm(ms: number, waitingFor: string): void;
  clear(): void;
}

function deadline(stop: AbortSignal): Deadline {
  const giveUp = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let expired: string | null = null;
  return {
    signal: AbortSignal.any([stop, giveUp.signal]),
    get expired() {
      return expired;
    },
    arm(ms, waitingFor) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        expired = `OpenRouter ${waitingFor} for ${ms / 1000} s`;
        giveUp.abort();
      }, ms);
    },
    clear: () => clearTimeout(timer),
  };
}

/** Fetch's own failures sorted: the turn was stopped, the wait gave up, or the connection failed. */
function failure(error: unknown, signal: AbortSignal, expired: string | null): ProviderError {
  if (error instanceof ProviderError) return error;
  if (signal.aborted) return new ProviderError('stopped', 'stopped', { cause: error });
  if (expired !== null) return new ProviderError('unavailable', expired, { cause: error });
  return new ProviderError('offline', `OpenRouter connection failed (${error instanceof Error ? error.name : 'unknown'})`, { cause: error });
}

/** Her replies from a model on OpenRouter. The key leaves main only in this request's Authorization header. */
export function createOpenRouterProvider({ model, key, baseUrl, fetch: send = fetch, log = console }: OpenRouterProviderOptions): Provider {
  return {
    async reply(request, { signal, onText }) {
      const wait = deadline(signal);
      wait.arm(FIRST_BYTE_MS, 'answered nothing');
      try {
        const response = await send(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...TITLE_HEADER },
          body: JSON.stringify(requestBody(model, request)),
          signal: wait.signal,
        });
        wait.arm(IDLE_MS, 'sent nothing');
        if (!response.ok || response.body === null) {
          const body: unknown = await response.json().catch(() => null);
          throw new ProviderError(problemForStatus(response.status), `OpenRouter HTTP ${response.status}${codeOf(body)}`);
        }
        const gathered: Gathered = { text: '', calls: new Map(), finish: null, usage: null };
        for await (const data of dataLines(response.body)) {
          wait.arm(IDLE_MS, 'sent nothing');
          if (data.trim() === '[DONE]') return reply(gathered);
          let chunk: unknown;
          try {
            chunk = JSON.parse(data);
          } catch {
            continue;
          }
          const before = gathered.text;
          gather(gathered, chunk);
          if (gathered.text !== before) onText(joinTexts([gathered.text]));
        }
        if (gathered.finish !== null) return reply(gathered);
        throw new ProviderError('failed', 'OpenRouter stream ended early');
      } catch (error) {
        const problem = failure(error, signal, wait.expired);
        if (problem.problem !== 'stopped') log.warn(`[orca] an OpenRouter request failed: ${problem.message}`);
        throw problem;
      } finally {
        wait.clear();
      }
    },
  };
}

const isFree = (model: Record<string, unknown>): boolean => {
  if (string(model['id']).endsWith(':free')) return true;
  const pricing = model['pricing'];
  return isRecord(pricing) && pricing['prompt'] === '0' && pricing['completion'] === '0';
};

/** The free models in a `/models` answer, by name. Anything malformed is left out. */
export function freeModels(raw: unknown): OpenRouterModel[] {
  const data = isRecord(raw) && Array.isArray(raw['data']) ? raw['data'] : [];
  return data
    .filter(isRecord)
    .filter((m) => string(m['id']).trim() !== '' && isFree(m))
    .map((m) => ({ id: string(m['id']), name: string(m['name']).trim() || string(m['id']) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const LIST_TIMEOUT_MS = 20_000;

/** The free models that take tools, asked without the key. */
export async function listFreeModels({ baseUrl, fetch: send = fetch, signal }: { readonly baseUrl: string; readonly fetch?: Fetch; readonly signal?: AbortSignal }): Promise<OpenRouterModelsResult> {
  let response: Response;
  try {
    const timeout = AbortSignal.timeout(LIST_TIMEOUT_MS);
    response = await send(`${baseUrl}/models?supported_parameters=tools`, { headers: TITLE_HEADER, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  } catch {
    return { ok: false, problem: 'offline' };
  }
  if (!response.ok) return { ok: false, problem: response.status >= 500 ? 'unavailable' : 'failed' };
  try {
    return { ok: true, models: freeModels(await response.json()) };
  } catch {
    return { ok: false, problem: 'failed' };
  }
}
