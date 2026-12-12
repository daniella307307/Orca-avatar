import type { ElectronApplication } from '@playwright/test';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

/** One org.freedesktop.Notifications.Notify call, as the desktop's notification service received it. */
export interface NotifyCall {
  readonly appName: string;
  readonly summary: string;
  readonly body: string;
  /** Button labels, without the implicit default action. */
  readonly actions: string[];
  readonly desktopEntry: string | null;
}

/** dbus-monitor prints the arguments one per line; the method's own arguments sit at a three-space indent. */
function parseNotify(block: string): NotifyCall | null {
  const top = [...block.matchAll(/^ {3}string "(.*)"$/gm)].map((m) => m[1] as string);
  if (top.length < 4) return null;
  const [appName, , summary, body] = top as [string, string, string, string];
  const actionList = /^ {3}array \[\n([\s\S]*?)^ {3}\]/m.exec(block)?.[1] ?? '';
  const pairs = [...actionList.matchAll(/^ {6}string "(.*)"$/gm)].map((m) => m[1] as string);
  const actions = pairs.filter((_, i) => i % 2 === 1 && pairs[i - 1] !== 'default');
  const desktopEntry = /string "desktop-entry"\n\s*variant\s+string "([^"]*)"/.exec(block)?.[1] ?? null;
  return { appName, summary, body, actions, desktopEntry };
}

/** The bus name of the desktop's notification service (gnome-shell here). */
async function notificationServer(): Promise<string> {
  const { stdout } = await promisify(execFile)('gdbus', ['call', '--session', '--dest', 'org.freedesktop.DBus', '--object-path', '/org/freedesktop/DBus', '--method', 'org.freedesktop.DBus.GetNameOwner', 'org.freedesktop.Notifications']);
  const owner = /'(:[\d.]+)'/.exec(stdout)?.[1];
  if (!owner) throw new Error(`no notification service on the session bus: ${stdout}`);
  return owner;
}

/**
 * Watches Notify calls to the desktop's notification service. Only calls whose body
 * contains `marker` are kept, so other apps' notifications are never read into a test.
 * The service may pass each one on to other listeners with a Notify of its own; those
 * copies are not what the app sent, and are left out.
 */
export async function watchNotifications(marker: string) {
  const server = await notificationServer();
  const monitor = spawn('dbus-monitor', ['--session', "type='method_call',interface='org.freedesktop.Notifications',member='Notify'"], { stdio: ['ignore', 'pipe', 'ignore'] });
  let text = '';
  monitor.stdout.setEncoding('utf8');
  monitor.stdout.on('data', (chunk: string) => (text += chunk));
  // dbus-monitor needs a moment to become a monitor; a call before that is missed.
  await new Promise((r) => setTimeout(r, 1000));
  return {
    calls: (): NotifyCall[] =>
      text
        .split(/\n(?=method call )/)
        .filter((block) => block.slice(0, block.indexOf('\n')).includes(` destination=${server} `))
        .map(parseNotify)
        .filter((c): c is NotifyCall => c !== null && c.body.includes(marker)),
    stop: () => void monitor.kill('SIGTERM'),
  };
}

export interface Notice {
  readonly title: string;
  readonly body: string;
  readonly actions: string[];
  /** Electron's `show` event fired: the notification service took it. */
  readonly shown: boolean;
}

/**
 * Records every Notification main shows from now on. With `display: false` none reaches the
 * desktop; the objects are kept so a test can send them the click or button press a person would.
 */
export async function captureNotices(app: ElectronApplication, { display }: { display: boolean }): Promise<void> {
  await app.evaluate(({ Notification }, display) => {
    const g = globalThis as unknown as { __notices: Notice[]; __noticeObjects: Electron.Notification[] };
    g.__notices = [];
    g.__noticeObjects = [];
    const original = Notification.prototype.show;
    Notification.prototype.show = function (this: Electron.Notification) {
      const record = { title: this.title, body: this.body, actions: this.actions.map((a) => a.text ?? ''), shown: false };
      g.__notices.push(record);
      g.__noticeObjects.push(this);
      this.once('show', () => (record.shown = true));
      if (display) original.call(this);
    };
  }, display);
}

export const notices = (app: ElectronApplication): Promise<Notice[]> => app.evaluate(() => (globalThis as unknown as { __notices: Notice[] }).__notices);

/** What a person's click on the notification, or on its button `actionIndex`, would make Electron emit. */
export const pressNotice = (app: ElectronApplication, index: number, actionIndex: number | 'click'): Promise<void> =>
  app.evaluate(
    (_electron, [index, actionIndex]) => {
      const notice = (globalThis as unknown as { __noticeObjects: Electron.Notification[] }).__noticeObjects[index as number];
      if (!notice) throw new Error(`no notification ${index}`);
      if (actionIndex === 'click') notice.emit('click', {});
      else notice.emit('action', { actionIndex }, actionIndex);
    },
    [index, actionIndex] as const,
  );
