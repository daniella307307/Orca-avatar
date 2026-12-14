import type Anthropic from '@anthropic-ai/sdk';
import type { Usage } from './history';
import { joinTexts, ProviderError, type Provider, type ProviderRequest } from './provider';
import { localIso } from './time';

type Block = Anthropic.Beta.BetaContentBlockParam;

export interface ScriptedReply {
  readonly content: readonly Block[];
  readonly stopReason: Anthropic.Beta.BetaStopReason;
  readonly usage?: Usage;
  /** Streams its text, then waits until the turn is stopped: for testing Stop. */
  readonly hang?: boolean;
}

/** What the script answers request `index` with: a reply, or a failure. */
export type Script = (request: ProviderRequest, index: number) => ScriptedReply | ProviderError;

export interface ScriptedProvider extends Provider {
  /** Every request, serialized when it was made: the bytes a real provider would have sent. */
  readonly requests: readonly string[];
}

const tokens = (value: unknown) => Math.ceil(JSON.stringify(value).length / 4);

/** Made-up usage in the API's shape: the prefix is written on the first request and read on every later one. */
const syntheticUsage = (request: ProviderRequest, content: readonly Block[], index: number): Usage => {
  const prefix = tokens({ system: request.system, tools: request.tools });
  return { input: tokens(request.messages), cacheRead: index > 0 ? prefix : 0, cacheWrite: index > 0 ? 0 : prefix, output: tokens(content) };
};

const stopped = () => new ProviderError('stopped', 'stopped');

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(stopped());
    const timer = ms === Infinity ? undefined : setTimeout(done, ms);
    function done() {
      signal.removeEventListener('abort', abort);
      resolve();
    }
    function abort() {
      clearTimeout(timer);
      reject(stopped());
    }
    signal.addEventListener('abort', abort, { once: true });
  });
}

/**
 * A provider that answers from a script, streaming each text block a word at a time. Tests give it
 * exact replies; the live e2e and the RAM measurement give it `demoScript`. It never touches the network.
 */
export function createScriptedProvider(script: Script, { wordMs = 0 }: { wordMs?: number } = {}): ScriptedProvider {
  const requests: string[] = [];
  return {
    requests,
    async reply(request, { signal, onText }) {
      const index = requests.length;
      requests.push(JSON.stringify(request));
      const step = script(request, index);
      await pause(wordMs, signal);
      if (step instanceof ProviderError) throw step;
      const finished: string[] = [];
      for (const block of step.content) {
        if (block.type !== 'text') continue;
        const words = block.text.split(/(?<=\s)/);
        for (let i = 1; i <= words.length; i++) {
          onText(joinTexts([...finished, words.slice(0, i).join('')]));
          await pause(wordMs, signal);
        }
        finished.push(block.text);
      }
      if (step.hang) await pause(Infinity, signal);
      const usage = step.usage ?? syntheticUsage(request, step.content, index);
      return { content: [...step.content], stopReason: step.stopReason, usage, rawUsage: { synthetic: true, ...usage } };
    },
  };
}

// The blocks a real reply carries, in the shapes the API returns them.
export const thinking = (n: number): Block => ({ type: 'thinking', thinking: '', signature: `scripted-signature-${n}` });
export const text = (value: string): Block => ({ type: 'text', text: value });
export const toolUse = (id: string, name: string, input: Record<string, unknown>): Block => ({ type: 'tool_use', id, name, input });

const lastTold = (messages: readonly Anthropic.Beta.BetaMessageParam[]): string => {
  for (const message of [...messages].reverse()) {
    if (message.role !== 'user') continue;
    if (typeof message.content === 'string') return message.content;
    const said = message.content.flatMap((b) => (b.type === 'text' ? [b.text] : []));
    if (said.length > 0) return said.join(' ');
  }
  return '';
};

const HOUR = 3_600_000;

/**
 * The live e2e's twin: asked to be reminded of something, she sets a reminder two hours ahead with
 * `add_reminder`, then confirms from the tool's result; asked to be shown her room, she opens it with `open_world`;
 * anything else she repeats back.
 */
export const demoScript =
  (clock: () => number): Script =>
  (request, index) => {
    const last = request.messages.at(-1);
    const result = last?.role === 'user' && Array.isArray(last.content) ? last.content.find((b) => b.type === 'tool_result') : undefined;
    if (result) {
      const answer = JSON.parse(String(result.content)) as { ok?: boolean; detail?: string; opened?: string };
      const line = !answer.ok ? `I couldn’t: ${answer.detail ?? 'something went wrong'}` : answer.opened ? 'Here it is.' : 'Done. It’s in your Inbox.';
      return { content: [thinking(index), text(line)], stopReason: 'end_turn' };
    }
    const said = lastTold(request.messages);
    if (/show me my room/i.test(said)) {
      return { content: [thinking(index), text('Opening it.'), toolUse(`toolu_scripted_${index}`, 'open_world', { place: 'world' })], stopReason: 'tool_use' };
    }
    const remind = /remind me to (.+?)[.!?]*$/i.exec(said);
    if (remind) {
      const what = remind[1]!.charAt(0).toUpperCase() + remind[1]!.slice(1);
      return {
        content: [thinking(index), text('On it.'), toolUse(`toolu_scripted_${index}`, 'add_reminder', { text: what, due: localIso(clock() + 2 * HOUR) })],
        stopReason: 'tool_use',
      };
    }
    return { content: [thinking(index), text(`You said: ${said}`)], stopReason: 'end_turn' };
  };
