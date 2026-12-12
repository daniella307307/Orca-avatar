import { joinDesktopSession } from '../app/desktopSession';
import { dispatchAvatar } from '../avatar/engine/controller';
import { onceRendered } from '../avatar/rendered';
import { platform } from '../platform';

/** Her startup hello. It goes straight to this window's engine: not a history entry, and not relayed. */
const greet = () => dispatchAvatar({ type: 'activity', record: { event: { type: 'session.started' }, at: Date.now() } });

/** The companion page exists only in the desktop shell, where it joins the shared session. */
export function startCompanion(): void {
  if (platform.kind !== 'desktop') return;
  joinDesktopSession(platform.desktop);
  // Waits for her to be on screen, so the wave is seen rather than played to an empty window while the model loads.
  void platform.desktop.startupGreeting().then((yes) => yes && onceRendered(greet));
}
