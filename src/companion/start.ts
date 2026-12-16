import { joinDesktopSession } from '../app/desktopSession';
import { dispatchAvatar } from '../avatar/engine/controller';
import { lipSyncWhileSaying } from '../avatar/mouth';
import { onceRendered } from '../avatar/rendered';
import { platform } from '../platform';
import { startCapture } from '../voice/capture';
import captureWorkletUrl from '../voice/capture.worklet.ts?worker&url';
import { createLipSync } from '../voice/lipsync';
import { createPlayback } from '../voice/playback';
import { startVoiceSession } from '../voice/session';

/** Her startup hello. It goes straight to this window's engine: not a history entry, and not relayed. */
const greet = () => dispatchAvatar({ type: 'activity', record: { event: { type: 'session.started' }, at: Date.now() } });

/** The companion page exists only in the desktop shell, where it joins the shared session. */
export function startCompanion(): void {
  if (platform.kind !== 'desktop') return;
  joinDesktopSession(platform.desktop);
  const voice = platform.desktop.voice;
  const playback = createPlayback({ played: (utterance) => voice.played(utterance) });
  startVoiceSession({ link: voice, capture: (push, options) => startCapture({ workletUrl: captureWorkletUrl, push, ...options }), playback });
  lipSyncWhileSaying(voice, createLipSync(playback.analyser));
  // Waits for her to be on screen, so the wave is seen rather than played to an empty window while the model loads.
  void platform.desktop.startupGreeting().then((yes) => yes && onceRendered(greet));
}
