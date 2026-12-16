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
 * `add_reminder`, then confirms from the tool's result; asked to be shown her room, she opens it with `open_world`; asked for a focus session ("start a 25 minute focus", or "focus until I stop") she starts it with `start_focus`, and "end focus" ends it with `end_focus`; asked to "try on Mini handbag" she puts it on with `try_item`, and "wear my Picnic outfit" wears that saved outfit with `wear_saved_outfit`; told "I'm coding now" (or studying, working, relaxing), she sets that mode; told "remember that ..." (or "remember mood: ...") she saves it, and "forget ..." deletes the one the notes list that contains those words;
 * anything else she repeats back.
 */
export const demoScript =
  (clock: () => number): Script =>
  (request, index) => {
    const last = request.messages.at(-1);
    const result = last?.role === 'user' && Array.isArray(last.content) ? last.content.find((b) => b.type === 'tool_result') : undefined;
    if (result) {
      const answer = JSON.parse(String(result.content)) as { ok?: boolean; detail?: string; opened?: string; mode?: string; id?: number; reminder?: unknown; started?: boolean; ended?: boolean; wearing?: readonly string[] };
      const line = !answer.ok
        ? `I couldn’t: ${answer.detail ?? 'something went wrong'}`
        : answer.opened
          ? 'Here it is.'
          : answer.mode
            ? `Noted: ${answer.mode}.`
            : answer.started
              ? 'Focus started.'
              : answer.ended !== undefined
                ? answer.ended
                  ? 'Focus ended.'
                  : 'No focus session was running.'
            : answer.wearing
              ? 'Wearing it.'
            : answer.id !== undefined
              ? 'Okay, I’ll remember that.'
              : answer.reminder
                ? 'Done. It’s in your Inbox.'
                : 'Forgotten.';
      return { content: [thinking(index), text(line)], stopReason: 'end_turn' };
    }
    const said = lastTold(request.messages);
    if (/show me my room/i.test(said)) {
      return { content: [thinking(index), text('Opening it.'), toolUse(`toolu_scripted_${index}`, 'open_world', { place: 'world' })], stopReason: 'tool_use' };
    }
    const tryOn = /^try on (.+?)[.!?]*$/i.exec(said);
    if (tryOn) return { content: [thinking(index), text('Okay.'), toolUse(`toolu_scripted_${index}`, 'try_item', { item: tryOn[1]! })], stopReason: 'tool_use' };
    const outfit = /^wear my (.+?) outfit[.!?]*$/i.exec(said);
    if (outfit) return { content: [thinking(index), text('Okay.'), toolUse(`toolu_scripted_${index}`, 'wear_saved_outfit', { outfit: outfit[1]! })], stopReason: 'tool_use' };
    const focus = /\bstart a (\d+) minute focus\b/i.exec(said);
    if (focus) return { content: [thinking(index), text('Okay.'), toolUse(`toolu_scripted_${index}`, 'start_focus', { minutes: Number(focus[1]) })], stopReason: 'tool_use' };
    if (/\bfocus until i stop\b/i.test(said)) return { content: [thinking(index), text('Okay.'), toolUse(`toolu_scripted_${index}`, 'start_focus', { minutes: null })], stopReason: 'tool_use' };
    if (/^end focus\b/i.test(said)) return { content: [thinking(index), text('Okay.'), toolUse(`toolu_scripted_${index}`, 'end_focus', {})], stopReason: 'tool_use' };
    const mode = /\bi(?:'|’)m (coding|studying|working|relaxing) now\b/i.exec(said);
    if (mode) return { content: [thinking(index), text('Okay.'), toolUse(`toolu_scripted_${index}`, 'set_mode', { mode: mode[1]!.toLowerCase() })], stopReason: 'tool_use' };
    const memory = /^remember (mood: |that )?(.+?)[.!?]*$/i.exec(said);
    if (memory) {
      const kind = memory[1]?.toLowerCase() === 'mood: ' ? 'mood' : 'fact';
      const what = memory[2]!.charAt(0).toUpperCase() + memory[2]!.slice(1);
      return { content: [thinking(index), text('Saving that.'), toolUse(`toolu_scripted_${index}`, 'remember', { text: what, kind })], stopReason: 'tool_use' };
    }
    const forgetting = /^forget (?:that )?(.+?)[.!?]*$/i.exec(said);
    if (forgetting) {
      const wanted = forgetting[1]!.toLowerCase();
      const notes = request.messages.flatMap((m) => (m.role === 'system' && typeof m.content === 'string' ? [m.content] : []));
      const line = notes.reverse().flatMap((n) => n.split('\n')).find((l) => /^\d+: /.test(l) && l.toLowerCase().includes(wanted));
      if (!line) return { content: [thinking(index), text('I can’t find that one.')], stopReason: 'end_turn' };
      return { content: [thinking(index), text('Forgetting it.'), toolUse(`toolu_scripted_${index}`, 'forget', { id: Number.parseInt(line, 10) })], stopReason: 'tool_use' };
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
