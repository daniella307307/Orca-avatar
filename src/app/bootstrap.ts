import { activityBus } from '../activity/bus';
import { installDomEmitters } from '../activity/emitters';
import { connectMuse } from '../avatar';
import { safeLocalStorage } from '../platform/storage';
import { useNotifications } from '../modules/notifications/store';
import { checkDueTasks } from '../modules/tasks/store';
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
    useNotifications.getState().notify('system', 'Welcome to ORCA', 'Meet Scorpio Muse in the corner, and visit her world from the sidebar.');
  }
  activityBus.emit({ type: 'session.started' });

  checkDueTasks();
  setInterval(checkDueTasks, 15_000);
}
