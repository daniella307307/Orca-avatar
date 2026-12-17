import { randomUUID } from 'node:crypto';
import type Anthropic from '@anthropic-ai/sdk';
import { advanceTurn } from '../../../src/companion/chat/model';
import { describeShare, shareMessage, type Share } from '../../../src/context/share';
import { CHAT_TEXT_MAX, RETENTION_DAYS, type ChatEvent, type ChatProblem, type ChatEventBody, type ChatSendResult, type ChatSnapshot, type ChatTurn, type ChatView, type ReturnedMessage } from '../../../src/platform/contract';
import { addUsage, chatEntries, NO_USAGE, type ConversationRow, type ConversationTable, type DisplayLine, type MessageRow, type NewMessage, type TurnOutcome } from './history';
import { contextNote, type Names, type NoteSource, type Prefix, type TurnMode } from './prompt';
import { ProviderError, replyText, type Provider } from './provider';
import { runTool, type ToolDeps } from './tools';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * After this long without a message, the next one starts a new conversation. The prompt cache is
 * long cold by then (5 minutes), a new session is usually a new topic, and it bounds how much
 * history each request carries, since 5a has no compaction.
 */
export const IDLE_GAP_MS = 6 * HOUR;

// Retention deletes conversations idle for whole days, so it can never reach the live one.
if (IDLE_GAP_MS >= Math.min(...RETENTION_DAYS) * DAY) throw new Error('the idle gap must be shorter than the shortest retention');

/** Requests in one turn before she stops calling tools: a model that keeps retrying a tool cannot loop forever. */
export const MAX_ROUNDS = 8;

export interface EngineDeps {
  readonly table: ConversationTable;
  readonly prefix: Prefix;
  /** The model a new conversation uses. A conversation keeps the model it started on. */
  readonly model: () => string;
  /** Where replies come from, asked at every turn so a key saved meanwhile counts; otherwise why there is none. */
  readonly provider: () => Provider | NoProvider;
  readonly names: () => Names;
  readonly notes: () => NoteSource;
  readonly tools: ToolDeps;
  readonly retentionDays: () => number;
  /** To every window: what the companion shows while a turn runs. */
  readonly emit: (event: ChatEvent) => void;
  readonly clock?: () => number;
  readonly newId?: () => string;
  readonly log?: Pick<Console, 'error'>;
}

export interface ConversationEngine {
  /** What a window opening now shows, numbered with the last event it holds. */
  view(): ChatSnapshot;
  /** Settles a running turn, then tells every window the conversation shown changed, as after a model change. */
  refresh(): Promise<void>;
  /**
   * Starts a turn and returns at once; the reply arrives as events. A spoken turn asks for a reply short enough to hear. `share` is text from VS Code that goes with this message, which then needs no words of its own.
   * `onReturned` runs if this turn hands the message back to the input, before the windows hear it settled; a refused send starts no turn and never calls it.
   */
  send(text: string, mode: TurnMode, share?: Share | null, onReturned?: () => void): ChatSendResult;
  stop(): void;
  /** Settles a running turn, then makes the next message start a new conversation. */
  newChat(): Promise<void>;
  /** Settles a running turn, then deletes every conversation. */
  deleteAll(): Promise<void>;
  /** Deletes conversations idle longer than the retention setting. */
  prune(): void;
  /** Resolves when no turn is running. */
  idle(): Promise<void>;
}

/** Why no turn can start: no access to the chosen provider, or no model picked for it. */
export type NoProvider = Extract<ChatProblem, 'no-credentials' | 'no-model'>;

type Param = Anthropic.Beta.BetaMessageParam;

interface StoredConversation {
  readonly row: ConversationRow;
  readonly messages: MessageRow[];
}

const toParam = (row: MessageRow): Param => ({ role: row.role, content: JSON.parse(row.content) }) as Param;

/**
 * The conversation loop. Electron-free: main gives it the SQLite table, the provider, the tools and
 * a way to reach every window. History is append-only: every request is the stored conversation,
 * byte for byte as first sent, plus this turn's messages, so preserved thinking and the prompt
 * cache both see an unchanged prefix. A turn's messages are stored together when it ends.
 */
export function createEngine(deps: EngineDeps): ConversationEngine {
  const { table, prefix, emit, clock = Date.now, newId = randomUUID, log = console } = deps;
  let running: { readonly controller: AbortController; readonly done: Promise<void> } | null = null;
  /** The running turn as windows show it, for one that opens mid-turn. */
  let live: ChatTurn | null = null;
  /** The number of the last event sent. */
  let seq = 0;
  /** What the last kept note listed. The mood switch changes which memories a list holds, so it is part of it. */
  let listed: { readonly conversation: string; readonly revision: number; readonly guessMood: boolean } | null = null;
  let closeOwed = false;

  function closeOrOwe<T>(write: () => T): T {
    closeOwed = true;
    const result = write();
    closeOwed = false;
    return result;
  }

  /** Sends an event to every window, numbered, and keeps the live turn in step with it. */
  function publish(event: ChatEventBody): void {
    if (event.type === 'thinking' || event.type === 'streaming' || event.type === 'action') live = advanceTurn(live, event);
    emit({ ...event, seq: ++seq });
  }

  const sameBinding = (row: ConversationRow) => row.personaVersion === prefix.personaVersion && row.prefixHash === prefix.hash && row.model === deps.model();

  function stored(): StoredConversation | null {
    const row = table.latest();
    return row && { row, messages: table.messages(row.id) };
  }

  function displayed(now: number): StoredConversation | null {
    const conversation = stored();
    if (!conversation || !sameBinding(conversation.row)) return null;
    if (conversation.messages.length > 0 && now - conversation.row.lastAt > IDLE_GAP_MS) return null;
    return conversation;
  }

  function startConversation(now: number): ConversationRow {
    const row: ConversationRow = { id: newId(), startedAt: now, lastAt: now, personaVersion: prefix.personaVersion, prefixHash: prefix.hash, model: deps.model(), closedAt: null };
    table.start(row);
    return row;
  }

  function shown(): ChatView {
    const conversation = displayed(clock());
    return { entries: chatEntries(conversation?.messages ?? []), turn: live, closed: conversation !== null && conversation.row.closedAt !== null };
  }

  /** The view a turn settles with, or null when the conversation cannot be read: the turn settles either way, so no window is left busy. */
  function readable(): ChatView | null {
    try {
      return shown();
    } catch (error) {
      log.error('[orca] the chat could not be read', error);
      return null;
    }
  }

  function prune(): void {
    const removed = table.deleteBefore(clock() - deps.retentionDays() * DAY);
    if (removed > 0) console.info(`[orca] deleted ${removed} conversation(s) past the retention setting`);
  }

  async function turn(text: string, mode: TurnMode, provider: Provider, signal: AbortSignal, share: Share | null): Promise<{ outcome: TurnOutcome; kept: boolean }> {
    const startedAt = clock();
    const onScreen = displayed(startedAt);
    const current = !closeOwed && onScreen?.row.closedAt === null ? onScreen : null;
    if (!current) prune();
    const row = current?.row ?? closeOrOwe(() => startConversation(startedAt));
    const sent: Param[] = (current?.messages ?? []).map(toParam);
    const kept: NewMessage[] = [];
    const keep = (message: Param, display: readonly DisplayLine[] | null, usage: unknown = null) => {
      sent.push(message);
      kept.push({ role: message.role, content: JSON.stringify(message.content), display: display && display.length > 0 ? JSON.stringify(display) : null, usage: usage === null ? null : JSON.stringify(usage) });
    };
    /** Whether anything of hers is on screen this turn: words, or a line saying what a tool did. */
    let showed = false;
    const assistant = (content: Anthropic.Beta.BetaContentBlockParam[], usage: unknown) => {
      const said = replyText(content);
      if (said) showed = true;
      keep({ role: 'assistant', content }, said ? [{ kind: 'reply', text: said }] : null, usage);
    };

    // What they see is their words and a label for the text; what Claude gets is their words and the text, kept with the conversation.
    const shown = share ? [text, `[From VS Code: ${describeShare(share)}]`].filter(Boolean).join(' ') : text;
    publish({ type: 'thinking', entry: { id: `pending-${startedAt}`, kind: 'user', text: shown }, newChat: current === null });
    keep({ role: 'user', content: [{ type: 'text', text: share ? [text, shareMessage(share)].filter(Boolean).join('\n\n') : text }] }, [{ kind: 'user', text: shown }]);
    const source = deps.notes();
    const { memory } = source;
    const list = !memory.paused && (listed?.conversation !== row.id || listed.revision !== memory.revision || listed.guessMood !== source.guessMood);
    const noteMemory = memory.paused ? ({ state: 'paused' } as const) : list ? ({ state: 'list', items: memory.items } as const) : null;
    keep({ role: 'system', content: contextNote(startedAt, deps.names(), mode, { mode: source.mode, app: source.app, guessMood: source.guessMood, memory: noteMemory, focus: source.focus }) }, null);

    let usage = NO_USAGE;
    let requests = 0;
    let firstTextMs: number | null = null;
    let outcome: TurnOutcome = 'done';

    rounds: for (;;) {
      if (requests === MAX_ROUNDS) {
        outcome = 'tool-limit';
        break;
      }
      requests++;
      let streamed = '';
      let reply;
      try {
        reply = await provider.reply(
          { system: prefix.system, tools: prefix.tools, messages: sent },
          {
            signal,
            onText: (t) => {
              if (t && firstTextMs === null) firstTextMs = clock() - startedAt;
              streamed = t;
              publish({ type: 'streaming', text: t });
            },
          },
        );
      } catch (error) {
        outcome = error instanceof ProviderError ? error.problem : 'failed';
        if (!(error instanceof ProviderError)) log.error('[orca] a chat turn failed', error);
        // Stopped mid-reply: what she had said so far is kept, as text only.
        if (outcome === 'stopped' && streamed.trim()) assistant([{ type: 'text', text: streamed.trimEnd() }], null);
        break;
      }
      usage = addUsage(usage, reply.usage);
      // Stopped between the reply and its tools: neither is kept, so no tool call is left without its result.
      if (signal.aborted) {
        outcome = 'stopped';
        break;
      }
      const calls = reply.content.filter((b): b is Anthropic.Beta.BetaToolUseBlockParam => b.type === 'tool_use');
      switch (reply.stopReason) {
        case 'refusal':
          // The refused reply is discarded, partial text included; earlier rounds stay.
          outcome = 'refused';
          break rounds;
        case 'pause_turn':
          assistant(reply.content, reply.rawUsage);
          continue rounds;
        case 'max_tokens':
        case 'model_context_window_exceeded':
          outcome = reply.stopReason === 'max_tokens' ? 'cut-short' : 'full';
          // A tool call cut off mid-input is never run, and a reply holding one is not kept.
          if (calls.length === 0) assistant(reply.content, reply.rawUsage);
          break rounds;
        case 'tool_use': {
          if (calls.length === 0) break;
          assistant(reply.content, reply.rawUsage);
          const results = calls.map((call) => runTool(call, deps.tools));
          if (results.some((r) => r.closesConversation)) closeOrOwe(() => table.close(row.id, clock()));
          const notes = results.flatMap(({ note, memoryId }) => (note === null ? [] : [{ kind: 'action' as const, text: note, ...(memoryId === undefined ? {} : { memoryId }) }]));
          for (const [i, note] of notes.entries()) publish({ type: 'action', entry: { id: `pending-${startedAt}-${requests}-${i}`, ...note } });
          if (notes.length > 0) showed = true;
          keep({ role: 'user', content: results.map(({ result }) => result) }, notes);
          continue rounds;
        }
      }
      // end_turn, stop_sequence, and a tool_use reply without a call. One with no words is not kept, and is a problem only if she showed nothing at all.
      if (replyText(reply.content)) assistant(reply.content, reply.rawUsage);
      else if (!showed) outcome = 'empty';
      break;
    }

    // Nothing of hers to show: the turn is not kept, and the message goes back to the input.
    const keepTurn = kept.some((m) => m.role === 'assistant');
    // Only a kept turn's note stays with her, and a pause told her not to use the list, so resuming sends it again.
    if (keepTurn) listed = memory.paused ? null : list ? { conversation: row.id, revision: memory.revision, guessMood: source.guessMood } : listed;
    const endedAt = clock();
    table.commitTurn(row.id, { startedAt, firstTextMs, totalMs: endedAt - startedAt, requests, usage, outcome }, keepTurn ? kept : [], endedAt);
    return { outcome, kept: keepTurn };
  }

  async function settle(): Promise<void> {
    running?.controller.abort();
    await running?.done;
  }

  return {
    view: () => ({ ...shown(), seq }),
    async refresh() {
      await settle();
      publish({ type: 'reset', view: shown() });
    },
    send(raw, mode, share = null, onReturned) {
      if (running) return { ok: false, error: 'busy' };
      if (raw.length > CHAT_TEXT_MAX) return { ok: false, error: 'too-long' };
      const text = raw.trim();
      if (!text && !share) return { ok: false, error: 'empty' };
      const returned: ReturnedMessage = { text, to: mode.from };
      const provider = deps.provider();
      if (typeof provider === 'string') {
        onReturned?.();
        publish({ type: 'settled', view: readable(), problem: provider, returned });
        return { ok: true };
      }
      const controller = new AbortController();
      const done = turn(text, mode, provider, controller.signal, share)
        .catch((error: unknown): { outcome: TurnOutcome; kept: boolean } => {
          log.error('[orca] a chat turn could not be stored', error);
          return { outcome: 'failed', kept: false };
        })
        .then(({ outcome, kept }) => {
          running = null;
          live = null;
          const view = readable();
          // Unreadable, the conversation may not show her reply: a finished turn counts as failed, and the message goes back.
          const problem = outcome !== 'done' ? outcome : view === null ? 'failed' : null;
          // An empty reply asks for the message again. Only failed tool calls show nothing, so sending it again repeats nothing.
          const back = kept && view !== null && outcome !== 'empty' ? null : returned;
          if (back) onReturned?.();
          publish({ type: 'settled', view, problem, returned: back });
        })
        .catch((error: unknown) => log.error('[orca] a chat turn could not settle', error));
      running = { controller, done };
      return { ok: true };
    },
    stop: () => running?.controller.abort(),
    async newChat() {
      await settle();
      closeOrOwe(() => {
        if (stored()?.messages.length) startConversation(clock());
      });
      publish({ type: 'reset', view: shown() });
    },
    async deleteAll() {
      await settle();
      table.deleteAll();
      publish({ type: 'reset', view: shown() });
    },
    prune,
    idle: async () => {
      await running?.done;
    },
  };
}
