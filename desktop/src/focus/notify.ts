import { nativeImage, Notification } from 'electron';
import { LINE_ACTION_LABELS, lineActions, type FocusLine, type LineAction } from '../../../src/focus/model';

export interface FocusNoticeDeps {
  readonly iconPath: string;
  /** Her companion is on screen, so her line is already there with its buttons. */
  readonly companionShown: () => boolean;
  /** A button on the notification: the same answer as the same button on her line. */
  readonly respond: (lineId: number, action: LineAction, source: 'notice') => void;
  /** A click on the notification itself brings her back. */
  readonly showCompanion: () => void;
}

const TITLES: Readonly<Record<FocusLine['kind'], string>> = { end: 'Focus time is up', 'check-in': 'Checking in' };

/**
 * Her line as a desktop notification, only while her companion is not shown. It carries the line's own buttons. Unlike a
 * reminder it writes no inbox entry, because a line is a question for the moment it was asked.
 */
export function createFocusNotices(deps: FocusNoticeDeps): (line: FocusLine) => void {
  // A Notification that is garbage collected stops emitting click and action, so each is held until it closes.
  const live = new Set<Notification>();
  const icon = nativeImage.createFromPath(deps.iconPath).resize({ width: 128, height: 128 });
  return (line) => {
    if (deps.companionShown() || !Notification.isSupported()) return;
    const actions = lineActions(line.kind);
    const notification = new Notification({ title: TITLES[line.kind], body: line.text, icon, actions: actions.map((a) => ({ type: 'button', text: LINE_ACTION_LABELS[a] })) });
    live.add(notification);
    notification.on('action', (details, index) => {
      const action = actions[typeof details?.actionIndex === 'number' ? details.actionIndex : index];
      if (action) deps.respond(line.id, action, 'notice');
    });
    notification.on('click', deps.showCompanion);
    notification.on('close', () => live.delete(notification));
    notification.show();
  };
}
