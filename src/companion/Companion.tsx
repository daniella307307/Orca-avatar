import { useEffect, useState } from 'react';
// Direct imports, not the avatar index: that one also brings the router-bound FloatingMuse and the history store.
import { useAvatarEngine } from '../avatar/engine/controller';
import { MuseCanvasHost, MuseSurface } from '../avatar/MuseSurface';
import { useSpeech } from '../avatar/useSpeech';
import { FocusLine } from '../focus/FocusLine';
import { useTwinName } from '../me/profile';
import { platform } from '../platform';
import type { DesktopCapabilities } from '../platform';
import { CancelButton } from '../voice/CancelButton';
import { openMicrophone, voiceBubble } from '../voice/labels';
import { MicButton } from '../voice/MicButton';
import { MicIndicator } from '../voice/MicIndicator';
import { useVoiceStatus } from '../voice/useVoiceStatus';
import { ChatPanel, useShare } from './chat/ChatPanel';
import s from './Companion.module.css';

/**
 * The floating companion. Compact: her, her speech bubble, a handle to drag the window by and a
 * chat button; the handle stays clear of her, so clicking her still says hi. Expanded: her
 * portrait above the chat.
 */
export function Companion() {
  const state = useAvatarEngine((e) => e.state);
  const speech = useSpeech();
  const twinName = useTwinName();
  const desktop = platform.kind === 'desktop' ? platform.desktop : null;
  const [expanded, setExpanded] = useState(false);
  const voice = useVoiceStatus(desktop?.voice ?? null);

  // Main resizes the window first, so neither layout is ever drawn at the other's size for long.
  const expand = (next: boolean) => {
    if (!desktop) return;
    void desktop.companion.setExpanded(next).then(() => setExpanded(next));
  };

  const waiting = useShare(desktop?.share);
  useEffect(() => {
    if (waiting) expand(true);
  }, [waiting]);

  const setUpVoice = () => void desktop?.companion.openWorld('/voice');

  if (expanded && desktop) return <ExpandedCompanion desktop={desktop} twinName={twinName} state={state} onCollapse={() => expand(false)} onSetUpVoice={setUpVoice} />;
  const bubble = (voice && voiceBubble(voice)) ?? speech;

  return (
    <main className={s.companion} data-state={state} data-mic-open={voice !== null && openMicrophone(voice) !== null} aria-label={`${twinName}, your digital twin`}>
      <MicIndicator status={voice} className={s.micIndicator} />
      <div className={s.bubbleSlot} role="status" aria-live="polite">
        {bubble && <p className={s.bubble}>{bubble}</p>}
      </div>
      {desktop && <FocusLine link={desktop.focus} tone="glass" className={s.focusLine} />}
      <div className={s.stage}>
        <MuseSurface framing="full" />
      </div>
      <div className={s.handle} title={`Drag to move ${twinName}`} />
      {desktop && <MicButton voice={desktop.voice} status={voice} twinName={twinName} onSetup={setUpVoice} className={s.micButton} />}
      {desktop && <CancelButton voice={desktop.voice} status={voice} className={s.cancelButton} />}
      {desktop && (
        <button type="button" className={s.chatButton} aria-label={`Chat with ${twinName}`} title={`Chat with ${twinName}`} onClick={() => expand(true)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 5h16v10H9l-5 4z" />
          </svg>
        </button>
      )}
      <MuseCanvasHost />
    </main>
  );
}

function ExpandedCompanion({ desktop, twinName, state, onCollapse, onSetUpVoice }: { desktop: DesktopCapabilities; twinName: string; state: string; onCollapse: () => void; onSetUpVoice: () => void }) {
  return (
    <main className={`${s.companion} ${s.expanded}`} data-state={state} aria-label={`${twinName}, your digital twin`}>
      <header className={s.header}>
        <div className={s.portrait}>
          <MuseSurface framing="portrait" interactive={false} mask="circle" />
        </div>
        <h1 className={s.name}>{twinName}</h1>
        <button type="button" className={s.collapse} aria-label={`Back to ${twinName}`} title={`Back to ${twinName}`} onClick={onCollapse}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 12h12" />
          </svg>
        </button>
      </header>
      <FocusLine link={desktop.focus} tone="glass" className={s.chatFocusLine} />
      <ChatPanel chat={desktop.chat} assistant={desktop.assistant} twinName={twinName} place="companion" voice={{ link: desktop.voice, openSetup: onSetUpVoice }} context={desktop.context} focus={{ link: desktop.focus, openSettings: () => void desktop.companion.openWorld('/focus') }} memory={desktop.memory} share={desktop.share} openPrivacy={() => void desktop.companion.openWorld('/privacy')} />
      <MuseCanvasHost />
    </main>
  );
}
