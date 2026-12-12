import { activityBus } from '../activity/bus';
import { installDomEmitters } from '../activity/emitters';
import { connectMuse } from '../avatar';
import { platform } from '../platform';
import { safeLocalStorage } from '../platform/storage';
import { useNotifications } from '../modules/inbox/store';
import { joinDesktopSession } from './desktopSession';
import { MODULE_NAMES } from './modules';

let started = false;

const welcome = () =>
  useNotifications.getState().notify('system', 'Welcome to ORCA ✨', 'This little corner is all about you. Say hi to your twin, and tell her your name on the Me page.');

/** Idempotent app start: safe under React StrictMode and hot reload. */
export function bootstrap() {
  if (started) return;
  started = true;
  if (platform.kind === 'desktop') {
    joinDesktopSession(platform.desktop);
    // Main answers yes once per app, so windows opening together still welcome you once.
    if (platform.desktop.claimOnce('welcome')) welcome();
  } else {
    connectMuse(activityBus, MODULE_NAMES);
    installDomEmitters(activityBus);
    if (!safeLocalStorage.getItem('orca.welcomed')) {
      safeLocalStorage.setItem('orca.welcomed', '1');
      welcome();
    }
  }
  activityBus.emit({ type: 'session.started' });
}
