import { app, shell, type Session, type WebContents } from 'electron';
import { isAppUrl, isExternalHttps } from './navigation';

export interface MicrophoneRequest {
  readonly permission: string;
  readonly mediaTypes: readonly string[] | undefined;
  readonly requestingUrl: string;
  readonly isMainFrame: boolean;
  readonly fromCompanion: boolean;
  readonly voiceEnabled: boolean;
}

export function microphoneAllowed(request: MicrophoneRequest): boolean {
  const { mediaTypes } = request;
  return (
    request.permission === 'media' &&
    mediaTypes?.length === 1 &&
    mediaTypes[0] === 'audio' &&
    request.isMainFrame &&
    isAppUrl(request.requestingUrl) &&
    request.fromCompanion &&
    request.voiceEnabled
  );
}

export interface MicrophonePolicy {
  isCompanion(contents: WebContents): boolean;
  voiceEnabled(): boolean;
}

/** The check handler and the device handler refuse outright: the page needs neither to capture audio. */
export function lockDownSession(session: Session, policy: MicrophonePolicy): void {
  session.setPermissionRequestHandler((contents, permission, callback, details) =>
    callback(
      microphoneAllowed({
        permission,
        mediaTypes: 'mediaTypes' in details ? details.mediaTypes : undefined,
        requestingUrl: details.requestingUrl,
        isMainFrame: details.isMainFrame,
        fromCompanion: contents !== null && policy.isCompanion(contents),
        voiceEnabled: policy.voiceEnabled(),
      }),
    ),
  );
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
export function installSecurity(policy: MicrophonePolicy): void {
  app.on('web-contents-created', (_event, contents) => lockDownWebContents(contents));
  app.on('session-created', (session) => lockDownSession(session, policy));
}
