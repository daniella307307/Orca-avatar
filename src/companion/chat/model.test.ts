import type { ChatEntry, ChatEventBody } from '../../platform/contract';
import { EMPTY_CHAT, fromSnapshot, PROBLEM_PLAIN, PROBLEM_SAID, reduceChat, visibleLines, type ChatState } from './model';

const entry = (id: string, kind: ChatEntry['kind'], text: string): ChatEntry => ({ id, kind, text });
const texts = (state: ChatState) => visibleLines(state).map((l) => [l.kind, l.text]);
/** Main's next events, numbered after the last one the state holds. */
const play = (state: ChatState, ...events: ChatEventBody[]) => events.reduce((s, event) => reduceChat(s, { ...event, seq: s.seq + 1 }), state);

describe('the chat as a turn runs', () => {
  it('shows their message, her reply as it streams, and what she did', () => {
    let state = fromSnapshot({ entries: [entry('1.0', 'user', 'Hi'), entry('2.0', 'reply', 'Hello!')], turn: null, closed: false, seq: 0 });
    state = play(state, { type: 'thinking', entry: entry('p', 'user', 'Remind me to stretch'), newChat: false }, { type: 'streaming', text: 'On' }, { type: 'streaming', text: 'On it.' });
    expect(state.turn).not.toBeNull();
    expect(texts(state).slice(2)).toEqual([
      ['user', 'Remind me to stretch'],
      ['reply', 'On it.'],
    ]);
    state = play(state, { type: 'action', entry: entry('a', 'action', 'Reminder set for Fri 11:00: Stretch') }, { type: 'streaming', text: 'Done.' });
    expect(texts(state).slice(2)).toEqual([
      ['user', 'Remind me to stretch'],
      ['reply', 'On it.'],
      ['action', 'Reminder set for Fri 11:00: Stretch'],
      ['reply', 'Done.'],
    ]);
  });

  it('a retried request can take streamed text back', () => {
    const state = play(EMPTY_CHAT, { type: 'thinking', entry: entry('p', 'user', 'Hi'), newChat: false }, { type: 'streaming', text: 'Hel' }, { type: 'streaming', text: '' });
    expect(texts(state)).toEqual([['user', 'Hi']]);
  });

  it('ends with what main stored, and the problem if there was one', () => {
    let state = play(EMPTY_CHAT, { type: 'thinking', entry: entry('p', 'user', 'Hi'), newChat: false }, { type: 'settled', view: { entries: [], turn: null, closed: false }, problem: 'offline', returned: { text: 'Hi', to: 'companion' } });
    expect(state).toEqual({ entries: [], turn: null, problem: 'offline', closed: false, seq: 2 });
    state = play(state, { type: 'thinking', entry: entry('q', 'user', 'Hi'), newChat: false });
    expect(state.problem).toBeNull();
  });

  it('keeps the conversation shown when main could not read it', () => {
    const hi = entry('1.0', 'user', 'Hi');
    const state = play(fromSnapshot({ entries: [hi], turn: null, closed: false, seq: 0 }), { type: 'thinking', entry: entry('p', 'user', 'Hello'), newChat: false }, { type: 'settled', view: null, problem: 'failed', returned: { text: 'Hello', to: 'world' } });
    expect(state).toEqual({ entries: [hi], turn: null, problem: 'failed', closed: false, seq: 2 });
  });

  it('starts over on New chat or Delete all', () => {
    const state = play(fromSnapshot({ entries: [entry('1.0', 'user', 'Hi')], turn: null, closed: true, seq: 4 }), { type: 'reset', view: { entries: [], turn: null, closed: false } });
    expect(state).toEqual({ ...EMPTY_CHAT, seq: 5 });
  });

  it('once she forgot something, keeps the chat shown until the next message, which starts from an empty chat', () => {
    const forgotten = [entry('1.0', 'user', 'Forget the Bob one'), entry('2.0', 'action', 'Forgot memory 1'), entry('2.1', 'reply', 'Forgotten.')];
    let state = play(EMPTY_CHAT, { type: 'thinking', entry: entry('p', 'user', 'Forget the Bob one'), newChat: false }, { type: 'settled', view: { entries: forgotten, turn: null, closed: true }, problem: null, returned: null });
    expect(state).toMatchObject({ entries: forgotten, closed: true });
    expect(fromSnapshot({ entries: forgotten, turn: null, closed: true, seq: 2 })).toEqual(state);
    state = play(state, { type: 'thinking', entry: entry('q', 'user', 'Thanks'), newChat: true });
    expect(state.closed).toBe(false);
    expect(texts(state)).toEqual([['user', 'Thanks']]);
  });
});

it('words every problem in character, naming no service, so the line is true whoever answers', () => {
  for (const said of Object.values(PROBLEM_SAID)) {
    expect(said).toMatch(/\S/);
    expect(said).not.toMatch(/Claude|Anthropic|OpenRouter/);
  }
});

it('says plainly which service a problem came from', () => {
  expect(PROBLEM_PLAIN.claude.offline).toMatch(/Anthropic/);
  for (const problem of ['no-credentials', 'no-model', 'auth', 'offline', 'rate-limit', 'unavailable', 'model', 'rejected', 'refused'] as const) {
    expect(PROBLEM_PLAIN.openrouter[problem]).not.toMatch(/Claude declined|Anthropic/);
  }
  expect(PROBLEM_PLAIN.openrouter['rate-limit']).toMatch(/50 requests a day/);
  expect(PROBLEM_PLAIN.openrouter['no-model']).toMatch(/Pick one of OpenRouter’s free models/);
});
