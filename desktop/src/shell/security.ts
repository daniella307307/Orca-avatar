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

/**
 * The check handler answers the same rule for an audio check, which is what lets her page read device names
 * (Chromium hides them until the check passes). It grants no capture: that stays with the request handler. Chromium
 * gates speaker names on the same audio check, so while voice is on her page can read the names of the speakers as
 * well as the microphones; ORCA's code keeps only the microphones (`src/voice/capture.ts`). Video and every other
 * check are refused, so camera names stay blank, and so is the device handler.
 */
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
  session.setPermissionCheckHandler((contents, permission, _origin, details) =>
    microphoneAllowed({
      permission,
      mediaTypes: 'mediaType' in details && details.mediaType !== undefined ? [details.mediaType] : undefined,
      requestingUrl: details.requestingUrl ?? '',
      isMainFrame: details.isMainFrame ?? false,
      fromCompanion: contents !== null && policy.isCompanion(contents),
      voiceEnabled: policy.voiceEnabled(),
    }),
  );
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
