import { activityBus } from '../activity/bus';
import { joinDesktopSession } from '../app/desktopSession';
import { dispatchAvatar } from '../avatar/engine/controller';
import { onceRendered } from '../avatar/rendered';
import { platform } from '../platform';
import { startCapture } from '../voice/capture';
import captureWorkletUrl from '../voice/capture.worklet.ts?worker&url';
import { createPlayback } from '../voice/playback';
import { startVoiceSession } from '../voice/session';

/** Her startup hello. It goes straight to this window's engine: not a history entry, and not relayed. */
const greet = () => dispatchAvatar({ type: 'activity', record: { event: { type: 'session.started' }, at: Date.now() } });

/** The companion page exists only in the desktop shell, where it joins the shared session. */
export function startCompanion(): void {
  if (platform.kind !== 'desktop') return;
  joinDesktopSession(platform.desktop);
  // Her thinking pose while the model works on a reply, compact or expanded.
  platform.desktop.chat.onEvent((event) => {
    if (event.type === 'thinking') activityBus.emit({ type: 'request.started', requestId: 'chat' });
    else if (event.type === 'settled') activityBus.emit({ type: 'request.settled', requestId: 'chat' });
  });
  const voice = platform.desktop.voice;
  startVoiceSession({ link: voice, capture: (push) => startCapture({ workletUrl: captureWorkletUrl, push }), playback: createPlayback({ played: (utterance) => voice.played(utterance) }) });
  // Waits for her to be on screen, so the wave is seen rather than played to an empty window while the model loads.
  void platform.desktop.startupGreeting().then((yes) => yes && onceRendered(greet));
}
