import { activityBus } from '../activity/bus';
import { installDomEmitters } from '../activity/emitters';
import { connectMuse } from '../avatar';
import { safeLocalStorage } from '../platform/storage';
import { useNotifications } from '../modules/inbox/store';
import { MODULE_NAMES } from './modules';

let started = false;

/** Idempotent app start: safe under React StrictMode and hot reload. */
export function bootstrap() {
  if (started) return;
  started = true;
  connectMuse(activityBus, MODULE_NAMES);
  installDomEmitters(activityBus);

  if (!safeLocalStorage.getItem('orca.welcomed')) {
    safeLocalStorage.setItem('orca.welcomed', '1');
    useNotifications.getState().notify('system', 'Welcome to ORCA ✨', 'This little corner is all about you. Say hi to your twin, and tell her your name on the Me page.');
  }
  activityBus.emit({ type: 'session.started' });
}
