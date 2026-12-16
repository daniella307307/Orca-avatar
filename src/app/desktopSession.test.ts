import type { ActivityEvent, ActivityRecord } from '../activity/events';
import type { DesktopCapabilities } from '../platform';
import type { ChatEvent, ChatLink, ChatSnapshot } from '../platform/contract';
import { fakeVoice, status } from '../voice/testing';

vi.mock('../avatar/engine/controller', async (real) => ({ ...(await real<typeof import('../avatar/engine/controller')>()), connectAvatarEngine: () => () => undefined }));
vi.mock('../activity/emitters', () => ({ installDomEmitters: () => () => undefined }));
vi.mock('../avatar/rendered', () => ({ onceRendered: (run: () => void) => run() }));

const { activityBus } = await import('../activity/bus');
const { useAvatarEngine } = await import('../avatar/engine/controller');
const { joinDesktopSession } = await import('./desktopSession');

let hidden = false;
Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
const setOnScreen = (shown: boolean) => {
  hidden = !shown;
  document.dispatchEvent(new Event('visibilitychange'));
};
const settle = () => new Promise((r) => setTimeout(r, 0));

function fakeChat(view: ChatSnapshot = { entries: [], turn: null, closed: false, seq: 0 }) {
  let listener: ((event: ChatEvent) => void) | null = null;
  const chat = { view: async () => view, onEvent: (l: (event: ChatEvent) => void) => ((listener = l), () => (listener = null)) } as unknown as ChatLink;
  return { chat, emit: (event: ChatEvent) => listener?.(event) };
}
const quiet = () => ({ voice: fakeVoice().link, chat: fakeChat().chat });

const reminder: ActivityRecord = { event: { type: 'notification.received', category: 'reminder' }, at: 1 };

describe('a desktop window and the lines main held', () => {
  it('asks at start and again each time it comes back on screen, and says what it gets', async () => {
    const answers: ActivityRecord[][] = [[], [reminder], []];
    const takeHeld = vi.fn(async () => answers.shift() ?? []);
    const desktop = { ...quiet(), activity: { send: () => undefined, onRelay: () => () => undefined, clearHistory: () => undefined, takeHeld } } as unknown as DesktopCapabilities;
    const said: ActivityEvent[] = [];
    activityBus.subscribe(({ event, relayed }) => void (relayed && said.push(event)));

    joinDesktopSession(desktop);
    await settle();
    expect(said).toEqual([]);

    // Hidden, then shown again without a reload: main held her line meanwhile.
    setOnScreen(false);
    setOnScreen(true);
    await settle();
    expect(said).toEqual([{ type: 'notification.received', category: 'reminder' }]);
    expect(takeHeld).toHaveBeenCalledTimes(2);
  });
});

describe('a desktop window and her conversation', () => {
  const entry = { id: '1.0', kind: 'user', text: 'Hi' } as const;
  const thinking = (seq: number): ChatEvent => ({ type: 'thinking', entry, newChat: false, seq });
  const settled = (seq: number): ChatEvent => ({ type: 'settled', problem: null, view: null, returned: null, seq }) as unknown as ChatEvent;

  const after = (change: () => void) => (change(), useAvatarEngine.getState().state);

  it('listens, thinks and talks as voice and chat say, and lets go when they stop', async () => {
    const voice = fakeVoice();
    const chat = fakeChat();
    joinDesktopSession({ ...quiet(), voice: voice.link, chat: chat.chat, activity: { send: () => undefined, onRelay: () => () => undefined, clearHistory: () => undefined, takeHeld: async () => [] } } as unknown as DesktopCapabilities);
    await settle();

    expect([
      after(() => voice.change(status({ phase: 'listening' }))),
      after(() => voice.change(status({ phase: 'transcribing' }))),
      after(() => chat.emit(thinking(1))),
      after(() => voice.change(status({ phase: 'speaking' }))),
      after(() => voice.change(status({ phase: 'speaking', saying: true }))),
      after(() => chat.emit(settled(2))),
      after(() => voice.change(status({ phase: 'ready' }))),
    ]).toEqual(['listening', 'thinking', 'thinking', 'thinking', 'talking', 'talking', 'idle']);
  });

  it('thinks at once in a window that opens while a turn is running', async () => {
    const chat = fakeChat({ entries: [], turn: { lines: [entry], streaming: '' }, closed: false, seq: 4 });
    joinDesktopSession({ ...quiet(), chat: chat.chat, activity: { send: () => undefined, onRelay: () => () => undefined, clearHistory: () => undefined, takeHeld: async () => [] } } as unknown as DesktopCapabilities);
    await settle();
    expect(useAvatarEngine.getState().state).toBe('thinking');
  });
});
