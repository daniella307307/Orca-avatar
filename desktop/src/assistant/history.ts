import type { ChatEntry, ChatProblem } from '../../../src/platform/contract';

/**
 * A conversation is bound to the prefix it started with: the persona version, the hash of the
 * frozen system prompt and tools, and the model. Preserved thinking and the prompt cache both need
 * those bytes unchanged for the conversation's whole life, so a change starts a new conversation.
 */
export interface ConversationRow {
  readonly id: string;
  readonly startedAt: number;
  /** When its last turn ended (or when it was started, while empty). */
  readonly lastAt: number;
  readonly personaVersion: string;
  readonly prefixHash: string;
  readonly model: string;
  readonly closedAt: number | null;
}

export type StoredRole = 'user' | 'assistant' | 'system';

/** One message as stored: `content` is the JSON replayed to the API, byte for byte, on every later request. */
export interface MessageRow {
  readonly id: number;
  readonly role: StoredRole;
  readonly content: string;
  /** JSON array of the chat lines this message shows (`DisplayLine[]`), or null for messages the chat does not show. */
  readonly display: string | null;
}

/** A chat line before main gives it an id. */
export type DisplayLine = Omit<ChatEntry, 'id'>;

export interface NewMessage {
  readonly role: StoredRole;
  readonly content: string;
  readonly display: string | null;
  /** The API's usage object for this assistant message, as JSON. */
  readonly usage: string | null;
}

export interface Usage {
  readonly input: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly output: number;
}

export const NO_USAGE: Usage = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };

export const addUsage = (a: Usage, b: Usage): Usage => ({
  input: a.input + b.input,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
  output: a.output + b.output,
});

/** How a turn ended: `done`, or the problem the chat showed. */
export type TurnOutcome = 'done' | ChatProblem;

/** What `npm run assistant:stats` reads back: one row per turn, whether or not its messages were kept. */
export interface TurnStats {
  readonly startedAt: number;
  /** From send to her first streamed text, or null when no text came. */
  readonly firstTextMs: number | null;
  readonly totalMs: number;
  /** API requests in this turn: one, plus one per tool round. */
  readonly requests: number;
  readonly usage: Usage;
  readonly outcome: TurnOutcome;
}

export interface ConversationTable {
  /** The open conversation, else the one started last. Null when there is none. */
  latest(): ConversationRow | null;
  /** Stores a new, open conversation and closes every other open one, in one transaction. */
  start(row: Omit<ConversationRow, 'closedAt'>): void;
  close(id: string, at: number): void;
  exists(id: string): boolean;
  messages(conversationId: string): MessageRow[];
  /** One turn's stats and its messages, in one transaction; the conversation's `lastAt` moves to `endedAt`. */
  commitTurn(conversationId: string, stats: TurnStats, messages: readonly NewMessage[], endedAt: number): void;
  /** Deletes whole conversations whose last turn ended before `cutoff`. Returns how many. */
  deleteBefore(cutoff: number): number;
  deleteAll(): void;
}

/** The chat as the companion shows it: each stored message's display lines, with ids stable across reads. */
export function chatEntries(rows: readonly MessageRow[]): ChatEntry[] {
  return rows.flatMap((row) => (row.display === null ? [] : (JSON.parse(row.display) as DisplayLine[]).map((line, i) => ({ id: `${row.id}.${i}`, ...line }))));
}
