import type { ChatEntry, ChatEvent, ChatEventBody, ChatProblem, ChatSnapshot, ChatTurn } from '../../platform/contract';

/** What the chat shows: the stored conversation, then the turn in progress. */
export interface ChatState {
  readonly entries: readonly ChatEntry[];
  /** The turn she is answering, or null when she is not. */
  readonly turn: ChatTurn | null;
  /** Why the last turn ended early, until the next message. */
  readonly problem: ChatProblem | null;
  /** Their message, when it was not kept: it goes back in the input. A new object each turn, so the same text given back twice still comes back. */
  readonly returned: { readonly text: string } | null;
  /** The number of main's last event this state holds. */
  readonly seq: number;
}

export const EMPTY_CHAT: ChatState = { entries: [], turn: null, problem: null, returned: null, seq: 0 };

export const fromSnapshot = (snapshot: ChatSnapshot): ChatState => ({ ...EMPTY_CHAT, entries: snapshot.entries, turn: snapshot.turn, seq: snapshot.seq });

type TurnEvent = Extract<ChatEventBody, { readonly type: 'thinking' | 'streaming' | 'action' }>;

/** The turn after one of its events. Main keeps its own copy the same way, for a window that opens mid-turn. */
export function advanceTurn(turn: ChatTurn | null, event: TurnEvent): ChatTurn {
  switch (event.type) {
    case 'thinking':
      return { lines: [event.entry], streaming: '' };
    case 'streaming':
      return { lines: turn?.lines ?? [], streaming: event.text };
    case 'action': {
      const lines = turn?.lines ?? [];
      const said = turn?.streaming ? [{ id: `${event.entry.id}-said`, kind: 'reply' as const, text: turn.streaming }] : [];
      return { lines: [...lines, ...said, event.entry], streaming: '' };
    }
  }
}

export function reduceChat(state: ChatState, event: ChatEvent): ChatState {
  // Sent before the snapshot this state started from, so already in it.
  if (event.seq <= state.seq) return state;
  const { seq } = event;
  switch (event.type) {
    case 'thinking':
      return { ...state, problem: null, returned: null, turn: advanceTurn(state.turn, event), seq };
    case 'streaming':
    case 'action':
      return { ...state, turn: advanceTurn(state.turn, event), seq };
    case 'settled':
      return { entries: event.view?.entries ?? state.entries, turn: null, problem: event.problem, returned: event.returned === null ? null : { text: event.returned }, seq };
    case 'reset':
      return { ...EMPTY_CHAT, entries: event.view.entries, turn: event.view.turn, seq };
  }
}

/** Every line on screen, in order. */
export function visibleLines(state: ChatState): ChatEntry[] {
  const lines = [...state.entries, ...(state.turn?.lines ?? [])];
  if (state.turn?.streaming) lines.push({ id: 'streaming', kind: 'reply', text: state.turn.streaming });
  return lines;
}

/** Each problem twice: her line, in character, then what happened, plainly. */
export const PROBLEM_LINES: Readonly<Record<ChatProblem, { readonly said: string; readonly plain: string | null }>> = {
  'no-credentials': {
    said: 'I’d love to chat, but I can’t reach Claude yet.',
    plain: 'Chat needs Claude access: set ANTHROPIC_API_KEY, paste an API key in chat settings, or sign in with `ant auth login`.',
  },
  auth: { said: 'Claude didn’t accept my pass just now.', plain: 'Anthropic refused the credentials (sign-in, permission or billing). Check them in chat settings.' },
  offline: { said: 'I can’t reach Claude from here right now.', plain: 'ORCA could not connect to Anthropic. Check the internet connection and try again.' },
  'rate-limit': { said: 'That’s a lot of chatting at once. Give me a minute?', plain: 'Anthropic’s rate limit was reached. Wait a little and send it again.' },
  unavailable: { said: 'Claude is swamped at the moment.', plain: 'Anthropic’s service is overloaded or unavailable. Try again shortly.' },
  model: { said: 'I can’t find the model I’m set to use.', plain: 'The model in chat settings does not exist, or this account cannot use it.' },
  rejected: {
    said: 'Claude won’t take my request the way I’m set up.',
    plain: 'Anthropic refused the request as invalid, so sending it again will not help. Choose another model in chat settings, or start a new chat.',
  },
  refused: { said: 'That one isn’t something I can help with.', plain: 'Claude declined to answer this message.' },
  'cut-short': { said: 'I ran out of room mid-thought.', plain: 'The reply hit its length limit and was cut short.' },
  full: { said: 'This chat has grown too long for me to follow.', plain: 'The conversation no longer fits. Start a new chat to keep talking.' },
  'tool-limit': { said: 'I got tangled up trying to do that.', plain: 'She stopped after too many actions in one reply. Try asking more simply.' },
  stopped: { said: 'Okay, stopping there.', plain: null },
  failed: { said: 'Something went wrong on my side.', plain: 'The request failed. Try sending it again.' },
};
