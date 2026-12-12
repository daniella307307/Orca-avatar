import type { ChatEntry, ChatEventBody } from '../../platform/contract';
import { EMPTY_CHAT, fromSnapshot, PROBLEM_LINES, reduceChat, visibleLines, type ChatState } from './model';

const entry = (id: string, kind: ChatEntry['kind'], text: string): ChatEntry => ({ id, kind, text });
const texts = (state: ChatState) => visibleLines(state).map((l) => [l.kind, l.text]);
/** Main's next events, numbered after the last one the state holds. */
const play = (state: ChatState, ...events: ChatEventBody[]) => events.reduce((s, event) => reduceChat(s, { ...event, seq: s.seq + 1 }), state);

describe('the chat as a turn runs', () => {
  it('shows their message, her reply as it streams, and what she did', () => {
    let state = fromSnapshot({ entries: [entry('1.0', 'user', 'Hi'), entry('2.0', 'reply', 'Hello!')], turn: null, seq: 0 });
    state = play(state, { type: 'thinking', entry: entry('p', 'user', 'Remind me to stretch') }, { type: 'streaming', text: 'On' }, { type: 'streaming', text: 'On it.' });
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
    const state = play(EMPTY_CHAT, { type: 'thinking', entry: entry('p', 'user', 'Hi') }, { type: 'streaming', text: 'Hel' }, { type: 'streaming', text: '' });
    expect(texts(state)).toEqual([['user', 'Hi']]);
  });

  it('ends with what main stored, and the problem if there was one', () => {
    let state = play(EMPTY_CHAT, { type: 'thinking', entry: entry('p', 'user', 'Hi') }, { type: 'settled', view: { entries: [], turn: null }, problem: 'offline', returned: 'Hi' });
    expect(state).toEqual({ entries: [], turn: null, problem: 'offline', returned: { text: 'Hi' }, seq: 2 });
    state = play(state, { type: 'thinking', entry: entry('q', 'user', 'Hi') });
    expect(state.problem).toBeNull();
  });

  it('keeps the conversation shown when main could not read it', () => {
    const hi = entry('1.0', 'user', 'Hi');
    const state = play(fromSnapshot({ entries: [hi], turn: null, seq: 0 }), { type: 'thinking', entry: entry('p', 'user', 'Hello') }, { type: 'settled', view: null, problem: 'failed', returned: 'Hello' });
    expect(state).toEqual({ entries: [hi], turn: null, problem: 'failed', returned: { text: 'Hello' }, seq: 2 });
  });

  it('starts over on New chat or Delete all', () => {
    const state = play(fromSnapshot({ entries: [entry('1.0', 'user', 'Hi')], turn: null, seq: 4 }), { type: 'reset', view: { entries: [], turn: null } });
    expect(state).toEqual({ ...EMPTY_CHAT, seq: 5 });
  });
});

it('words every problem in character', () => {
  for (const line of Object.values(PROBLEM_LINES)) expect(line.said).toMatch(/\S/);
});
