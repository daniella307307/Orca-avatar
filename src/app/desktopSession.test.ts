import type { ActivityEvent, ActivityRecord } from '../activity/events';
import type { DesktopCapabilities } from '../platform';

vi.mock('../avatar/engine/controller', () => ({ connectAvatarEngine: () => () => undefined }));
vi.mock('../activity/emitters', () => ({ installDomEmitters: () => () => undefined }));
vi.mock('../avatar/rendered', () => ({ onceRendered: (run: () => void) => run() }));

const { activityBus } = await import('../activity/bus');
const { joinDesktopSession } = await import('./desktopSession');

let hidden = false;
Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
const setOnScreen = (shown: boolean) => {
  hidden = !shown;
  document.dispatchEvent(new Event('visibilitychange'));
};
const settle = () => new Promise((r) => setTimeout(r, 0));

const reminder: ActivityRecord = { event: { type: 'notification.received', category: 'reminder' }, at: 1 };

describe('a desktop window and the lines main held', () => {
  it('asks at start and again each time it comes back on screen, and says what it gets', async () => {
    const answers: ActivityRecord[][] = [[], [reminder], []];
    const takeHeld = vi.fn(async () => answers.shift() ?? []);
    const desktop = { activity: { send: () => undefined, onRelay: () => () => undefined, clearHistory: () => undefined, takeHeld } } as unknown as DesktopCapabilities;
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
