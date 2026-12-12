import { nativeImage, Notification } from 'electron';
import { reminderTitle, type Fired } from './model';

export interface ReminderNoticeDeps {
  readonly iconPath: string;
  /** The inbox entry, the history entry and her line in every window. */
  readonly announce: (title: string, body: string) => void;
  readonly snooze: (id: string) => void;
  readonly done: (id: string) => void;
  /** A click on the notification itself. */
  readonly open: () => void;
}

/** The notification's buttons, in the order the desktop shows them. GNOME Shell advertises the `actions` capability. */
const ACTIONS = [
  { text: 'Snooze 10 min', run: 'snooze' },
  { text: 'Done', run: 'done' },
] as const;

/** Today's reminders say only the time; older ones say the date too. */
function formatDue(dueAt: number): string {
  const sameDay = new Date(dueAt).toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(undefined, sameDay ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' }).format(dueAt);
}

/**
 * Shows a reminder whose time came. It works with every window closed: the
 * notification goes from main to the desktop's notification service, and the
 * inbox entry goes into SQLite for the next window to read.
 */
export function createReminderNotices(deps: ReminderNoticeDeps): (fired: Fired) => void {
  // A Notification that is garbage collected stops emitting click and action, so each is held until it closes.
  const live = new Set<Notification>();
  // The 512 px app icon would travel as 1 MiB of raw pixels in every D-Bus Notify call (measured); 128 px is plenty.
  const icon = nativeImage.createFromPath(deps.iconPath).resize({ width: 128, height: 128 });
  return (fired) => {
    const { id, text } = fired.reminder;
    const title = reminderTitle(fired, formatDue);
    // The notification needs no database, so it goes first: an inbox write that fails must not cost the reminder.
    if (Notification.isSupported()) {
      const notification = new Notification({ title, body: text, icon, actions: ACTIONS.map(({ text: label }) => ({ type: 'button', text: label })) });
      live.add(notification);
      notification.on('action', (details, index) => {
        const action = ACTIONS[typeof details?.actionIndex === 'number' ? details.actionIndex : index];
        if (action) deps[action.run](id);
      });
      notification.on('click', deps.open);
      notification.on('close', () => live.delete(notification));
      notification.show();
    }
    try {
      deps.announce(title, text);
    } catch (error) {
      console.error('[orca] a reminder was shown but could not be added to the inbox', error);
    }
  };
}
