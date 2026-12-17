import type { ChatEntry, ChatEvent, ChatEventBody, ChatProblem, ChatProvider, ChatSnapshot, ChatTurn } from '../../platform/contract';

/** What the chat shows: the stored conversation, then the turn in progress. */
export interface ChatState {
  readonly entries: readonly ChatEntry[];
  /** The turn she is answering, or null when she is not. */
  readonly turn: ChatTurn | null;
  /** Why the last turn ended early, until the next message. */
  readonly problem: ChatProblem | null;
  readonly closed: boolean;
  /** The number of main's last event this state holds. */
  readonly seq: number;
}

export const EMPTY_CHAT: ChatState = { entries: [], turn: null, problem: null, closed: false, seq: 0 };

export const fromSnapshot = (snapshot: ChatSnapshot): ChatState => ({ ...EMPTY_CHAT, entries: snapshot.entries, turn: snapshot.turn, closed: snapshot.closed, seq: snapshot.seq });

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
      return { ...state, entries: event.newChat ? [] : state.entries, problem: null, closed: false, turn: advanceTurn(state.turn, event), seq };
    case 'streaming':
    case 'action':
      return { ...state, turn: advanceTurn(state.turn, event), seq };
    case 'settled':
      return { entries: event.view?.entries ?? state.entries, turn: null, problem: event.problem, closed: event.view?.closed ?? state.closed, seq };
    case 'reset':
      return { ...EMPTY_CHAT, entries: event.view.entries, turn: event.view.turn, closed: event.view.closed, seq };
  }
}

/** Every line on screen, in order. */
export function visibleLines(state: ChatState): ChatEntry[] {
  const lines = [...state.entries, ...(state.turn?.lines ?? [])];
  if (state.turn?.streaming) lines.push({ id: 'streaming', kind: 'reply', text: state.turn.streaming });
  return lines;
}

/** Her line for each problem, in character. It never names a service, so it is true whoever answers, and voice can say it. */
export const PROBLEM_SAID: Readonly<Record<ChatProblem, string>> = {
  'no-credentials': 'I’d love to chat, but I’m not connected yet.',
  'no-model': 'I’d love to chat, but I need a model picked first.',
  auth: 'My pass wasn’t accepted just now.',
  offline: 'I can’t get through from here right now.',
  'rate-limit': 'That’s a lot of chatting. I need a break before the next one.',
  unavailable: 'Everything’s swamped at the moment.',
  model: 'I can’t find the model I’m set to use.',
  'not-free': 'The model I’m set to use isn’t on the free list any more, so I didn’t send that.',
  rejected: 'My request won’t go through the way I’m set up.',
  refused: 'That one isn’t something I can help with.',
  empty: 'I lost my words just then. Could you say that again?',
  'cut-short': 'I ran out of room mid-thought.',
  full: 'This chat has grown too long for me to follow.',
  'tool-limit': 'I got tangled up trying to do that.',
  stopped: 'Okay, stopping there.',
  failed: 'Something went wrong on my side.',
};

const CLAUDE_PLAIN: Readonly<Record<ChatProblem, string | null>> = {
  'no-credentials': 'Chat needs Claude access: set ANTHROPIC_API_KEY, paste an API key in chat settings, or sign in with `ant auth login`.',
  'no-model': 'Pick a model in chat settings.',
  auth: 'Anthropic refused the credentials (sign-in, permission or billing). Check them in chat settings.',
  offline: 'ORCA could not connect to Anthropic. Check the internet connection and try again.',
  'rate-limit': 'Anthropic’s rate limit was reached. Wait a little and send it again.',
  unavailable: 'Anthropic’s service is overloaded or unavailable. Try again shortly.',
  model: 'The model in chat settings does not exist, or this account cannot use it.',
  'not-free': null,
  rejected: 'Anthropic refused the request as invalid, so sending it again will not help. Choose another model in chat settings, or start a new chat.',
  refused: 'Claude declined to answer this message.',
  empty: 'Claude sent back an empty reply. Send the message again.',
  'cut-short': 'The reply hit its length limit and was cut short.',
  full: 'The conversation no longer fits. Start a new chat to keep talking.',
  'tool-limit': 'She stopped after too many actions in one reply. Try asking more simply.',
  stopped: null,
  failed: 'The request failed. Try sending it again.',
};

/** What happened, plainly, for whoever answers. */
export const PROBLEM_PLAIN: Readonly<Record<ChatProvider, Readonly<Record<ChatProblem, string | null>>>> = {
  claude: CLAUDE_PLAIN,
  openrouter: {
    ...CLAUDE_PLAIN,
    'no-credentials': 'Chat through OpenRouter needs an OpenRouter API key. Paste one in chat settings, or switch back to Claude.',
    'no-model': 'Pick one of OpenRouter’s free models in chat settings. ORCA does not pick one for you.',
    auth: 'OpenRouter refused the key. Check it in chat settings.',
    offline: 'ORCA could not connect to OpenRouter. Check the internet connection and try again.',
    'rate-limit':
      'OpenRouter’s limit for free models was reached. Free models allow 50 requests a day, or 1000 a day once your OpenRouter account has bought at least 10 credits, and a reply where she uses a tool takes more than one. Try again later, or switch to Claude in chat settings.',
    unavailable: 'OpenRouter, or the company that runs this model, is unavailable right now. Try again shortly, or pick another free model.',
    model: 'OpenRouter does not offer the model in chat settings any more. Pick another free model.',
    'not-free': 'The model in chat settings is no longer on OpenRouter’s list of free models that can use her tools, so ORCA sent nothing to it. It may have a price now, or have been removed. Pick another free model in chat settings.',
    rejected: 'OpenRouter refused the request as invalid, so sending it again will not help. Pick another free model in chat settings, or start a new chat.',
    refused: 'The model declined to answer this message.',
    empty: 'The model sent back an empty reply. Send the message again, or pick another free model in chat settings.',
  },
};
