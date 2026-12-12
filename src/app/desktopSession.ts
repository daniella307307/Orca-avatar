import { activityBus } from '../activity/bus';
import { installDomEmitters } from '../activity/emitters';
import { engineFeed, joinActivityStream } from '../activity/relay';
import { connectAvatarEngine } from '../avatar/engine/controller';
import { onceRendered } from '../avatar/rendered';
import type { DesktopCapabilities } from '../platform';

/**
 * Starts this desktop window's part of the shared session: its avatar engine on
 * the app-wide event stream, and its own input signals. History is not connected
 * here: main folds every window's records into it.
 */
export function joinDesktopSession(desktop: DesktopCapabilities): void {
  connectAvatarEngine(engineFeed(activityBus));
  joinActivityStream(activityBus, desktop.activity);
  // "Coming back" is judged across windows by main, so a window never decides it alone.
  installDomEmitters(activityBus, { resumeAfterMs: Number.POSITIVE_INFINITY });
  // A notice main raised while no window was on screen (a reminder that fired with every window closed or hidden):
  // she says it once she is on screen here. Stamped now, or her engine would treat it as long over.
  const sayHeld = () =>
    void desktop.activity.takeHeld().then((held) => {
      if (held.length > 0) onceRendered(() => held.forEach(({ event }) => activityBus.receive({ event, at: Date.now() })));
    });
  sayHeld();
  // A hidden companion shown again does not reload, so a page also asks each time it comes back on screen.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) sayHeld();
  });
}
