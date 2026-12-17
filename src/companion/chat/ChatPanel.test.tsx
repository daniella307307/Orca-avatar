import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { Memory } from '../../context/memory';
import type { Share } from '../../context/share';
import type { AssistantLink, AssistantStatus, ChatEntry, ChatEvent, ChatEventBody, ChatLink, ChatSnapshot, MemoryLink, OpenRouterModel, ShareLink } from '../../platform/contract';
import { fakeVoice, status as voiceStatus } from '../../voice/testing';
import { ChatPanel } from './ChatPanel';

const KEY = 'sk-ant-test-0000-not-a-real-key-ABCDEFGH';

const stored = (entries: ChatEntry[] = [], closed = false): ChatSnapshot => ({ entries, turn: null, closed, seq: 0 });

/** Main's side of the chat. `view` may be held back, to deliver events before it. */
function fakeChat(view: ChatSnapshot | Promise<ChatSnapshot> = stored()) {
  const calls: string[] = [];
  const listeners = new Set<(event: ChatEvent) => void>();
  let seq = view instanceof Promise ? 0 : view.seq;
  let sendResult: { ok: false; error: 'share-changed' } | null = null;
  const chat: ChatLink = {
    view: () => Promise.resolve(view),
    send: async (text, shareId) => {
      calls.push(shareId === undefined ? `send ${text}` : `send ${text} with ${shareId}`);
      if (sendResult) return sendResult;
      return text.trim() || shareId !== undefined ? { ok: true } : { ok: false, error: 'empty' };
    },
    stop: async () => void calls.push('stop'),
    newChat: async () => void calls.push('new'),
    deleteAll: async () => void calls.push('delete all'),
    onEvent: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  /** An event as main sends it: numbered after the last one, unless the test numbers it. */
  const emit = async (event: ChatEventBody, at = ++seq) => act(async () => listeners.forEach((l) => l({ ...event, seq: (seq = at) })));
  return { chat, calls, emit, failWith: (result: typeof sendResult) => (sendResult = result) };
}

/** Main's side of the text VS Code handed over. */
function fakeShare(first: Share | null = null) {
  const calls: string[] = [];
  const listeners = new Set<(pending: Share | null) => void>();
  const link: ShareLink = {
    pending: async () => first,
    discard: async (id) => void calls.push(`discard ${id}`),
    onChange: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  return { link, calls, change: (next: Share | null) => act(async () => listeners.forEach((l) => l(next))) };
}

const FREE: readonly OpenRouterModel[] = [
  { id: 'vendor/small-model:free', name: 'Small Model (free)' },
  { id: 'vendor/big-model:free', name: 'Big Model (free)' },
];

function fakeAssistant(initial: Partial<AssistantStatus> = {}) {
  const received: unknown[] = [];
  const listed: string[] = [];
  let status: AssistantStatus = { provider: 'claude', credentials: 'none', keySaved: false, keyring: true, retentionDays: 30, model: 'claude-opus-5-5', openRouter: { keySaved: false, model: null }, ...initial };
  const assistant: AssistantLink = {
    status: async () => status,
    saveKey: async (key) => {
      received.push(key);
      if (!status.keyring) return { ok: false, error: 'no-keyring' };
      status = { ...status, keySaved: true, credentials: 'saved-key' };
      return { ok: true, status };
    },
    removeKey: async () => (status = { ...status, keySaved: false, credentials: 'none' }),
    setRetention: async (days) => (status = { ...status, retentionDays: days }),
    setModel: async (model) => ({ ok: true, status: (status = { ...status, model }) }),
    setProvider: async (provider) => (status = { ...status, provider }),
    saveOpenRouterKey: async (key) => {
      received.push(key);
      return { ok: true, status: (status = { ...status, openRouter: { ...status.openRouter, keySaved: true } }) };
    },
    removeOpenRouterKey: async () => (status = { ...status, openRouter: { ...status.openRouter, keySaved: false } }),
    openRouterModels: async () => {
      listed.push('list');
      return { ok: true, models: FREE };
    },
    setOpenRouterModel: async (id) => ({ ok: true, status: (status = { ...status, openRouter: { ...status.openRouter, model: id } }) }),
  };
  return { assistant, received, listed };
}

const show = async (chat: ChatLink, assistant = fakeAssistant().assistant) => {
  render(<ChatPanel chat={chat} assistant={assistant} twinName="Muse" place="companion" />);
  await act(async () => undefined);
};
const showWithShare = async (chat: ChatLink, share: ShareLink) => {
  render(<ChatPanel chat={chat} assistant={fakeAssistant().assistant} twinName="Muse" place="companion" share={share} />);
  await act(async () => undefined);
};
const input = () => screen.getByLabelText('Message Muse') as HTMLTextAreaElement;
const lines = () => [...screen.getByRole('list', { name: 'Conversation' }).querySelectorAll('li')].map((li) => li.textContent);

describe('the chat', () => {
  it('shows the stored conversation, then a turn as it streams', async () => {
    const { chat, calls, emit } = fakeChat(stored([{ id: '1.0', kind: 'user', text: 'Hi' }, { id: '2.0', kind: 'reply', text: 'Hello!' }]));
    await show(chat);
    expect(lines()).toEqual(['Hi', 'Hello!']);
    fireEvent.change(input(), { target: { value: 'Remind me to stretch' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    await act(async () => undefined);
    expect(calls).toEqual(['send Remind me to stretch']);
    expect(input().value).toBe('');

    await emit({ type: 'thinking', entry: { id: 'p', kind: 'user', text: 'Remind me to stretch' }, newChat: false });
    expect(screen.getByLabelText('Muse is thinking')).toBeTruthy();
    await emit({ type: 'streaming', text: 'On it.' });
    await emit({ type: 'action', entry: { id: 'a', kind: 'action', text: 'Reminder set for Fri 11:00: Stretch' } });
    expect(lines().slice(2)).toEqual(['Remind me to stretch', 'On it.', 'Reminder set for Fri 11:00: Stretch', '']);
    // Still working after the action: the dots are back until she writes again.
    expect(screen.getByLabelText('Muse is thinking')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(calls).toContain('stop');
  });

  describe('opened while she is answering', () => {
    const action: ChatEntry = { id: 'a', kind: 'action', text: 'Reminder set for Fri 11:00: Stretch' };
    const midTurn: ChatSnapshot = {
      entries: [{ id: '1.0', kind: 'user', text: 'Hi' }, { id: '2.0', kind: 'reply', text: 'Hello!' }],
      turn: { lines: [{ id: 'p', kind: 'user', text: 'Remind me to stretch' }, { id: 'a-said', kind: 'reply', text: 'On it.' }, action], streaming: '' },
      closed: false,
      seq: 3,
    };
    const whole = ['Hi', 'Hello!', 'Remind me to stretch', 'On it.', 'Reminder set for Fri 11:00: Stretch', 'Done.'];

    it('shows the turn so far, then the rest of it, when the view comes first', async () => {
      const { chat, emit } = fakeChat(midTurn);
      await show(chat);
      expect(lines().slice(0, 5)).toEqual(whole.slice(0, 5));
      expect(screen.getByLabelText('Muse is thinking')).toBeTruthy();
      await emit({ type: 'streaming', text: 'Done.' });
      expect(lines()).toEqual(whole);
      expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy();
    });

    it('keeps the events that beat the view, and shows none twice', async () => {
      let answer: (view: ChatSnapshot) => void = () => undefined;
      const { chat, emit } = fakeChat(new Promise<ChatSnapshot>((resolve) => (answer = resolve)));
      await show(chat);
      // Sent while the view was on its way: the action is already in it, the text is not.
      await emit({ type: 'action', entry: action }, 3);
      await emit({ type: 'streaming', text: 'Done.' }, 4);
      await act(async () => answer(midTurn));
      expect(lines()).toEqual(whole);
      expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy();
    });
  });

  it('opens with the cursor in the message box', async () => {
    await show(fakeChat().chat);
    expect(document.activeElement).toBe(input());
  });

  it('says what went wrong in character and plainly, and gives the message back', async () => {
    const { chat, emit } = fakeChat();
    await show(chat);
    await emit({ type: 'thinking', entry: { id: 'p', kind: 'user', text: 'Hello?' }, newChat: false });
    await emit({ type: 'settled', view: { entries: [], turn: null, closed: false }, problem: 'offline', returned: { text: 'Hello?', to: 'companion' } });
    expect(screen.getByText('I can’t get through from here right now.')).toBeTruthy();
    expect(screen.getByText(/could not connect to Anthropic/)).toBeTruthy();
    expect(input().value).toBe('Hello?');
  });

  it('words a problem for OpenRouter when OpenRouter answers, the free limit plainly', async () => {
    const { chat, emit } = fakeChat();
    await show(chat, fakeAssistant({ provider: 'openrouter' }).assistant);
    await emit({ type: 'settled', view: { entries: [], turn: null, closed: false }, problem: 'rate-limit', returned: { text: 'Hi', to: 'companion' } });
    expect(screen.getByText(/OpenRouter’s limit for free models was reached\. Free models allow 50 requests a day/)).toBeTruthy();
    expect(screen.queryByText(/Anthropic/)).toBeNull();
  });

  it('says to pick a model when OpenRouter has none, and points to the settings', async () => {
    const { chat, emit } = fakeChat();
    await show(chat, fakeAssistant({ provider: 'openrouter', openRouter: { keySaved: true, model: null } }).assistant);
    await emit({ type: 'settled', view: { entries: [], turn: null, closed: false }, problem: 'no-model', returned: { text: 'Hi', to: 'companion' } });
    expect(screen.getByText(/Pick one of OpenRouter’s free models in chat settings/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open chat settings' })).toBeTruthy();
  });

  it('says the model sent nothing when a reply was empty, and points to the settings to pick another', async () => {
    const { chat, emit } = fakeChat();
    await show(chat, fakeAssistant({ provider: 'openrouter' }).assistant);
    await emit({ type: 'settled', view: { entries: [], turn: null, closed: false }, problem: 'empty', returned: { text: 'Hi', to: 'companion' } });
    expect(screen.getByText(/The model sent back an empty reply\. Send the message again, or pick another free model/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open chat settings' })).toBeTruthy();
    expect(input().value).toBe('Hi');
  });

  it('says when the picked model is no longer free, and points to the settings to pick a free one', async () => {
    const { chat, emit } = fakeChat();
    await show(chat, fakeAssistant({ provider: 'openrouter' }).assistant);
    await emit({ type: 'settled', view: { entries: [], turn: null, closed: false }, problem: 'not-free', returned: { text: 'Hi', to: 'companion' } });
    expect(screen.getByText(/no longer on OpenRouter’s list of free models that can use her tools, so ORCA sent nothing to it\. It may have a price now, or have been removed\. Pick another free model/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open chat settings' })).toBeTruthy();
  });

  it('gives the message back every time, the same message twice included', async () => {
    const { chat, calls, emit } = fakeChat();
    await show(chat);
    fireEvent.change(input(), { target: { value: 'Hi' } });
    for (const attempt of [1, 2]) {
      fireEvent.keyDown(input(), { key: 'Enter' });
      await act(async () => undefined);
      expect(input().value).toBe('');
      // What main answers with no Claude access: the message, not kept, goes back.
      await emit({ type: 'settled', view: { entries: [], turn: null, closed: false }, problem: 'no-credentials', returned: { text: 'Hi', to: 'companion' } });
      expect([attempt, input().value]).toEqual([attempt, 'Hi']);
    }
    expect(calls).toEqual(['send Hi', 'send Hi']);
  });

  it('gives a message back only to the window it was typed in', async () => {
    const { chat, emit } = fakeChat();
    const { assistant } = fakeAssistant();
    const her = within(render(<ChatPanel chat={chat} assistant={assistant} twinName="Muse" place="companion" />).container);
    const world = within(render(<ChatPanel chat={chat} assistant={assistant} twinName="Muse" place="world" />).container);
    await act(async () => undefined);
    const typed = (panel: typeof her) => panel.getByLabelText('Message Muse') as HTMLTextAreaElement;
    fireEvent.change(typed(world), { target: { value: 'Hi from the world' } });
    fireEvent.keyDown(typed(world), { key: 'Enter' });
    await act(async () => undefined);
    await emit({ type: 'settled', view: { entries: [], turn: null, closed: false }, problem: 'no-credentials', returned: { text: 'Hi from the world', to: 'world' } });
    expect(typed(world).value).toBe('Hi from the world');
    expect(typed(her).value).toBe('');
  });

  it('points to the settings when there is no Claude access', async () => {
    const { chat, emit } = fakeChat();
    await show(chat);
    await emit({ type: 'settled', view: { entries: [], turn: null, closed: false }, problem: 'no-credentials', returned: { text: 'Hi', to: 'companion' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open chat settings' }));
    await act(async () => undefined);
    expect(screen.getByRole('region', { name: 'Chat settings' })).toBeTruthy();
  });

  it('says a request refused as invalid will not go through by sending it again, and points to the settings', async () => {
    const { chat, emit } = fakeChat();
    await show(chat);
    await emit({ type: 'settled', view: { entries: [], turn: null, closed: false }, problem: 'rejected', returned: { text: 'Hi', to: 'companion' } });
    expect(screen.getByText(/sending it again will not help/)).toBeTruthy();
    expect(screen.queryByText(/Try sending it again/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Open chat settings' })).toBeTruthy();
  });

  it('names what goes to Claude, a running focus session, reminders and dreams included', async () => {
    await show(fakeChat().chat);
    const notice = screen.getByText(/^Sent to Anthropic’s Claude:/).textContent;
    expect(notice).toMatch(/the chat so far with any text you send from VS Code and its language, ORCA’s instructions for her, what her tools read or change, and a note with the time and time zone, her name and yours if you set one, your mode and since when, any focus session you started, the kind of app in front of you if you turned that on, your memories, whether you spoke aloud, and whether memory is paused or mood guessing is off\./);
    expect(notice).toMatch(/Nothing else goes to Claude\./);
  });

  it('names OpenRouter and the model’s company as where it goes when OpenRouter answers, and follows a switch', async () => {
    const { chat, emit } = fakeChat();
    const { assistant } = fakeAssistant({ provider: 'openrouter' });
    await show(chat, assistant);
    const notice = screen.getByText(/^Sent to OpenRouter and to the company that runs the free model you picked:/).textContent;
    expect(notice).toMatch(/your memories, whether you spoke aloud/);
    expect(notice).toMatch(/depends on that company and on your OpenRouter privacy settings \(openrouter\.ai\/settings\/privacy\)/);
    expect(notice).not.toMatch(/Claude/);
    await assistant.setProvider('claude');
    await emit({ type: 'reset', view: { entries: [], turn: null, closed: false } });
    expect(screen.getByText(/^Sent to Anthropic’s Claude:/)).toBeTruthy();
  });

  it('names no provider, not even for a moment, until main says which one answers', async () => {
    const { chat, emit } = fakeChat();
    const { assistant } = fakeAssistant({ provider: 'openrouter' });
    let answer: (status: AssistantStatus) => void = () => {};
    const held: AssistantLink = { ...assistant, status: () => new Promise((resolve) => (answer = resolve)) };
    await show(chat, held);
    await emit({ type: 'settled', view: { entries: [], turn: null, closed: false }, problem: 'offline', returned: { text: 'Hi', to: 'companion' } });
    expect(screen.getByText('I can’t get through from here right now.')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Claude|Anthropic|OpenRouter/);
    await act(async () => answer(await assistant.status()));
    expect(screen.getByText(/^Sent to OpenRouter and to the company that runs the free model you picked:/)).toBeTruthy();
    expect(screen.getByText(/could not connect to OpenRouter/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Claude|Anthropic/);
  });

  it('forgets the old provider when the chat starts over, so a switch never shows the one it left', async () => {
    const { chat, emit } = fakeChat();
    const { assistant } = fakeAssistant({ provider: 'claude' });
    const answers: ((status: AssistantStatus) => void)[] = [];
    const held: AssistantLink = { ...assistant, status: () => new Promise((resolve) => answers.push(resolve)) };
    await show(chat, held);
    const before = await assistant.status();
    await act(async () => answers[0]!(before));
    expect(screen.getByText(/^Sent to Anthropic’s Claude:/)).toBeTruthy();
    await assistant.setProvider('openrouter');
    await emit({ type: 'reset', view: { entries: [], turn: null, closed: false } });
    await emit({ type: 'reset', view: { entries: [], turn: null, closed: false } });
    expect(document.body.textContent).not.toMatch(/Claude|Anthropic|OpenRouter/);
    await act(async () => answers[2]!(await assistant.status()));
    await act(async () => answers[1]!(before));
    expect(screen.getByText(/^Sent to OpenRouter and to the company that runs the free model you picked:/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Claude|Anthropic/);
  });

  it('offers the chat settings for an empty reply only when another free model could fix it', async () => {
    const { chat, emit } = fakeChat();
    await show(chat);
    await emit({ type: 'settled', view: { entries: [], turn: null, closed: false }, problem: 'empty', returned: { text: 'Hi', to: 'companion' } });
    expect(screen.getByText('Claude sent back an empty reply. Send the message again.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open chat settings' })).toBeNull();
  });

  describe('once she forgot something', () => {
    const forgotten: ChatEntry[] = [
      { id: '1.0', kind: 'user', text: 'Forget the Bob one' },
      { id: '2.0', kind: 'action', text: 'Forgot memory 1' },
      { id: '2.1', kind: 'reply', text: 'Forgotten.' },
    ];
    const closing = 'Your next message starts a new chat, so what she forgot is not sent again.';

    it('says under her reply, in every window, that the next message starts a new chat, which it does', async () => {
      const { chat, emit } = fakeChat();
      const { assistant } = fakeAssistant();
      const her = within(render(<ChatPanel chat={chat} assistant={assistant} twinName="Muse" place="companion" />).container);
      const world = within(render(<ChatPanel chat={chat} assistant={assistant} twinName="Muse" place="world" />).container);
      await act(async () => undefined);
      const shown = (panel: typeof her) => [...panel.getByRole('list', { name: 'Conversation' }).querySelectorAll('li')].map((li) => li.textContent);
      await emit({ type: 'settled', view: { entries: forgotten, turn: null, closed: true }, problem: null, returned: null });
      for (const panel of [her, world]) expect(shown(panel)).toEqual(['Forget the Bob one', 'Forgot memory 1', 'Forgotten.', closing]);
      await emit({ type: 'thinking', entry: { id: 'p', kind: 'user', text: 'Thanks' }, newChat: true });
      for (const panel of [her, world]) expect(shown(panel)).toEqual(['Thanks', '']);
    });

    it('says so in a window opened afterwards, as after a restart', async () => {
      await show(fakeChat(stored(forgotten, true)).chat);
      expect(lines()).toEqual(['Forget the Bob one', 'Forgot memory 1', 'Forgotten.', closing]);
    });

    it('says so only once her reply has settled, also in a window opened while she finishes it', async () => {
      const finishing: ChatSnapshot = { entries: [], turn: { lines: forgotten.slice(0, 2), streaming: 'Forgot' }, closed: true, seq: 3 };
      const { chat, emit } = fakeChat(finishing);
      await show(chat);
      expect(lines()).toEqual(['Forget the Bob one', 'Forgot memory 1', 'Forgot']);
      await emit({ type: 'settled', view: { entries: forgotten, turn: null, closed: true }, problem: null, returned: null });
      expect(lines()).toEqual(['Forget the Bob one', 'Forgot memory 1', 'Forgotten.', closing]);
    });
  });

  it('New chat asks main to start one', async () => {
    const { chat, calls } = fakeChat(stored([{ id: '1.0', kind: 'user', text: 'Hi' }]));
    await show(chat);
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    expect(calls).toEqual(['new']);
  });
});

describe('chat settings', () => {
  const open = async (assistant: AssistantLink, chat = fakeChat().chat) => {
    await show(chat, assistant);
    fireEvent.click(screen.getByRole('button', { name: 'Chat settings' }));
    await act(async () => undefined);
  };

  it('sends a pasted key once, then shows only that one is saved', async () => {
    const { assistant, received } = fakeAssistant();
    await open(assistant);
    fireEvent.change(screen.getByLabelText('API key'), { target: { value: KEY } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));
    await act(async () => undefined);
    expect(received).toEqual([KEY]);
    expect(screen.getByText('An API key is saved, encrypted by your system keyring.')).toBeTruthy();
    expect(document.body.innerHTML).not.toContain(KEY);
    expect(screen.getByRole('button', { name: 'Remove key' })).toBeTruthy();
  });

  it('explains why no key can be stored without a keyring', async () => {
    const { assistant } = fakeAssistant({ keyring: false });
    await open(assistant);
    expect(screen.getAllByText(/no keyring ORCA can encrypt a key with/).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('API key'), { target: { value: KEY } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));
    await act(async () => undefined);
    expect((screen.getByLabelText('API key') as HTMLInputElement).value).toBe('');
  });

  it('deletes all conversations only after a confirmation', async () => {
    const { chat, calls } = fakeChat();
    await open(fakeAssistant().assistant, chat);
    fireEvent.click(screen.getByRole('button', { name: 'Delete all conversations' }));
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Delete all' }));
    await act(async () => undefined);
    expect(calls).toEqual(['delete all']);
    expect(screen.getByText('All conversations deleted.')).toBeTruthy();
  });

  it('offers only the models ORCA can use, and switches on a choice', async () => {
    const { assistant } = fakeAssistant();
    await open(assistant);
    const select = screen.getByLabelText('Model') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2']);
    fireEvent.change(select, { target: { value: 'claude-sonnet-5-5' } });
    await act(async () => undefined);
    expect(select.value).toBe('claude-sonnet-5-5');
    expect(screen.getByText('Model saved. Your next message starts a new chat with it.')).toBeTruthy();
  });

  it('says where messages go with OpenRouter beside the switch, before it is on', async () => {
    const { assistant } = fakeAssistant();
    await open(assistant);
    const choice = screen.getByRole('radio', { name: 'OpenRouter, free models' }) as HTMLInputElement;
    expect(choice.checked).toBe(false);
    expect((screen.getByRole('radio', { name: 'Claude (default)' }) as HTMLInputElement).checked).toBe(true);
    const said = screen.getByTestId('openrouter-privacy').textContent;
    expect(said).toMatch(/goes to OpenRouter and to the company that runs the free model you pick/);
    expect(said).toMatch(/openrouter\.ai\/settings\/privacy/);
    expect(said).toMatch(/50 requests a day/);
  });

  it('switches to OpenRouter, saves its key once, and lists free models only when the picker opens', async () => {
    const { assistant, received, listed } = fakeAssistant();
    await open(assistant);
    fireEvent.click(screen.getByRole('radio', { name: 'OpenRouter, free models' }));
    await act(async () => undefined);
    expect(screen.queryByLabelText('Model')).toBeNull();
    expect(screen.getByTestId('openrouter-model').textContent).toBe('No model picked yet. Pick one to chat.');
    expect(listed).toEqual([]);

    const OR_KEY = 'sk-or-test-0000-not-a-real-key';
    fireEvent.change(screen.getByLabelText('OpenRouter API key'), { target: { value: OR_KEY } });
    fireEvent.click(screen.getByRole('button', { name: 'Save OpenRouter key' }));
    await act(async () => undefined);
    expect(received).toEqual([OR_KEY]);
    expect(screen.getByText('An OpenRouter key is saved, encrypted by your system keyring.')).toBeTruthy();
    expect(document.body.innerHTML).not.toContain(OR_KEY);

    fireEvent.click(screen.getByRole('button', { name: 'Choose a free model…' }));
    await act(async () => undefined);
    expect(listed).toEqual(['list']);
    const select = screen.getByLabelText('Free model') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(['', 'vendor/small-model:free', 'vendor/big-model:free']);
    fireEvent.change(select, { target: { value: 'vendor/big-model:free' } });
    await act(async () => undefined);
    expect(screen.getByTestId('openrouter-model').textContent).toBe('Chosen: Big Model (free)');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await act(async () => undefined);
    expect(listed).toEqual(['list', 'list']);
  });

  it('keeps showing the chosen model after it leaves the free list', async () => {
    const { assistant } = fakeAssistant({ provider: 'openrouter', openRouter: { keySaved: true, model: 'vendor/gone:free' } });
    await open(assistant);
    expect(screen.getByTestId('openrouter-model').textContent).toBe('Chosen: vendor/gone:free');
    fireEvent.click(screen.getByRole('button', { name: 'Choose a free model…' }));
    await act(async () => undefined);
    expect(screen.getByTestId('openrouter-model').textContent).toBe('Chosen: vendor/gone:free (no longer on OpenRouter’s free list)');
    expect((screen.getByLabelText('Free model') as HTMLSelectElement).value).toBe('vendor/gone:free');
  });

  it('changes how long conversations are kept', async () => {
    const { assistant } = fakeAssistant();
    await open(assistant);
    fireEvent.change(screen.getByLabelText('Keep conversations for'), { target: { value: '7' } });
    await act(async () => undefined);
    expect((screen.getByLabelText('Keep conversations for') as HTMLSelectElement).value).toBe('7');
  });
});

describe('voice in the chat', () => {
  const showWithVoice = async (initial = voiceStatus()) => {
    const voice = fakeVoice(initial);
    const setup: string[] = [];
    const { chat } = fakeChat();
    render(<ChatPanel chat={chat} assistant={fakeAssistant().assistant} twinName="Muse" place="companion" voice={{ link: voice.link, openSetup: () => void setup.push('setup') }} />);
    await act(async () => undefined);
    return { ...voice, setup };
  };

  it('puts her microphone beside Send, and presses it to listen', async () => {
    const { calls } = await showWithVoice();
    const mic = screen.getByRole('button', { name: 'Talk to Muse' });
    expect(mic.compareDocumentPosition(screen.getByRole('button', { name: 'Send' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(mic);
    expect(calls).toEqual(['listen']);
  });

  it('has no microphone while voice is off, and none at all without voice', async () => {
    await showWithVoice(voiceStatus({ enabled: false, phase: 'off' }));
    expect(screen.queryByRole('button', { name: /Talk to Muse/ })).toBeNull();
    const { chat } = fakeChat();
    render(<ChatPanel chat={chat} assistant={fakeAssistant().assistant} twinName="Muse" place="companion" />);
    await act(async () => undefined);
    expect(screen.queryByRole('button', { name: /Talk to Muse/ })).toBeNull();
  });

  it('says she is listening above the message box, and follows the phase', async () => {
    const voice = await showWithVoice();
    expect(screen.queryByText('Listening…')).toBeNull();
    act(() => voice.change(voiceStatus({ phase: 'listening' })));
    expect(screen.getByText('Listening…').getAttribute('role')).toBe('status');
    expect(screen.getByRole('button', { name: 'Done talking, send it to Muse' })).toBeTruthy();
    act(() => voice.change(voiceStatus({ phase: 'ready', problem: 'not-heard' })));
    expect(screen.getByText('I didn’t catch that.')).toBeTruthy();
  });

  it('shows an amber banner in the chat while the microphone is open for the wake word or for interruption, and not while it is closed or she simply listens', async () => {
    const voice = await showWithVoice();
    expect(screen.queryByTestId('microphone-open')).toBeNull();
    act(() => voice.change(voiceStatus({ microphone: 'wake-word' })));
    expect(screen.getByTestId('microphone-open').textContent).toBe('Microphone open, waiting for “Hey Orca”');
    act(() => voice.change(voiceStatus({ phase: 'listening', microphone: 'utterance' })));
    expect(screen.queryByTestId('microphone-open')).toBeNull();
    act(() => voice.change(voiceStatus({ phase: 'speaking', microphone: 'interrupt' })));
    expect(screen.getByTestId('microphone-open').textContent).toBe('Microphone open so you can interrupt her');
  });

  it('opens the voice settings from the chat settings', async () => {
    const { setup } = await showWithVoice();
    fireEvent.click(screen.getByRole('button', { name: 'Chat settings' }));
    await act(async () => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Voice settings…' }));
    expect(setup).toEqual(['setup']);
  });
});

describe('a remembered line', () => {
  const memory = (id: number): Memory => ({ id, text: 'Likes oat milk', kind: 'preference', createdAt: 1, updatedAt: 1 });

  function fakeMemory(initial: readonly Memory[]) {
    let listener: ((list: readonly Memory[]) => void) | null = null;
    const removed: number[] = [];
    const undone: number[] = [];
    const link: MemoryLink = {
      list: async () => initial,
      edit: async () => ({ ok: false, error: 'not-found' }),
      remove: async (id) => void removed.push(id),
      undo: async (id) => void undone.push(id),
      forgetAll: async () => undefined,
      onChange: (l) => {
        listener = l;
        return () => (listener = null);
      },
    };
    return { link, removed, undone, change: (list: readonly Memory[]) => act(async () => listener?.(list)) };
  }

  const chip: ChatEntry = { id: '3.0', kind: 'action', text: 'Remembered: Likes oat milk', memoryId: 7 };

  it('offers Undo while the memory exists, which takes the save back without ending the conversation', async () => {
    const { chat } = fakeChat(stored([chip]));
    const { link, removed, undone } = fakeMemory([memory(7)]);
    render(<ChatPanel chat={chat} assistant={fakeAssistant().assistant} twinName="Muse" place="companion" memory={link} />);
    await act(async () => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(undone).toEqual([7]);
    expect(removed).toEqual([]);
  });

  it('shows it removed, without Undo, once the memory is gone from anywhere', async () => {
    const { chat } = fakeChat(stored([chip]));
    const { link, change } = fakeMemory([memory(7)]);
    render(<ChatPanel chat={chat} assistant={fakeAssistant().assistant} twinName="Muse" place="companion" memory={link} />);
    await act(async () => undefined);
    await change([]);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(lines()).toContain('Remembered: Likes oat milkRemoved');
  });

  it('offers no Undo for another memory’s line, nor without a memory link', async () => {
    const { chat } = fakeChat(stored([{ ...chip, memoryId: 8 }]));
    const { link } = fakeMemory([memory(7)]);
    render(<ChatPanel chat={chat} assistant={fakeAssistant().assistant} twinName="Muse" place="companion" memory={link} />);
    await act(async () => undefined);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });
});

describe('text from VS Code waiting in the chat', () => {
  const share: Share = { id: 3, language: 'typescript', lines: 12, text: Array.from({ length: 12 }, (_, i) => `const line${i} = ${i};`).join('\n') };
  const waiting = () => screen.queryByRole('region', { name: 'Text from VS Code, waiting' });

  it('shows nothing when nothing was shared', async () => {
    await showWithShare(fakeChat().chat, fakeShare().link);
    expect(waiting()).toBeNull();
  });

  it('shows what is waiting, with a preview and the promise that nothing is sent yet, and sends nothing by showing it', async () => {
    const { chat, calls } = fakeChat();
    await showWithShare(chat, fakeShare(share).link);
    const box = within(waiting()!);
    expect(box.getByText('From VS Code: 12 lines of TypeScript')).toBeTruthy();
    expect(box.getByText(/const line0 = 0;/)).toBeTruthy();
    expect(box.queryByText(/const line11/)).toBeNull();
    expect(box.getByText(/Nothing is sent until you press Send/)).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it('sends it with the words typed so far when Send on it is pressed, even with none typed', async () => {
    const { chat, calls } = fakeChat();
    await showWithShare(chat, fakeShare(share).link);
    fireEvent.click(screen.getByRole('button', { name: 'Send the text from VS Code' }));
    await act(async () => undefined);
    fireEvent.change(input(), { target: { value: 'Is this right?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send the text from VS Code' }));
    await act(async () => undefined);
    expect(calls).toEqual(['send  with 3', 'send Is this right? with 3']);
  });

  it('goes with the next message however it is sent, and the composer can send it with no words', async () => {
    const { chat, calls } = fakeChat();
    await showWithShare(chat, fakeShare(share).link);
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.change(input(), { target: { value: 'Explain' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    await act(async () => undefined);
    expect(calls).toEqual(['send Explain with 3']);
  });

  it('discards it on Discard, and a newer share replaces it', async () => {
    const { link, calls, change } = fakeShare(share);
    await showWithShare(fakeChat().chat, link);
    await change({ ...share, id: 4, lines: 1, language: 'python', text: 'print(1)' });
    expect(within(waiting()!).getByText('From VS Code: 1 line of Python')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard the text from VS Code' }));
    expect(calls).toEqual(['discard 4']);
    await change(null);
    expect(waiting()).toBeNull();
    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('says so, and keeps what was typed, when the text changed under the person', async () => {
    const chat = fakeChat();
    chat.failWith({ ok: false, error: 'share-changed' });
    await showWithShare(chat.chat, fakeShare(share).link);
    fireEvent.change(input(), { target: { value: 'Explain' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    await act(async () => undefined);
    expect(screen.getByRole('alert').textContent).toMatch(/The text from VS Code changed/);
    expect(input().value).toBe('Explain');
  });
});
