import { app, shell, type Session, type WebContents } from 'electron';
import { isAppUrl, isExternalHttps } from './navigation';

/** Everything the page may ask the OS for is refused. Phase 4 grants the microphone through here, explicitly. */
export function lockDownSession(session: Session): void {
  session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  session.setDevicePermissionHandler(() => false);
}

/** No new windows, no navigation away from `app://orca`. https links go to the system browser. */
export function lockDownWebContents(contents: WebContents): void {
  contents.setWindowOpenHandler(({ url }) => {
    if (isExternalHttps(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    if (isExternalHttps(url)) void shell.openExternal(url);
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
}

/** Applies the rules to every web contents the app ever creates, including ones we forget about. */
export function installSecurity(): void {
  app.on('web-contents-created', (_event, contents) => lockDownWebContents(contents));
  app.on('session-created', lockDownSession);
}
