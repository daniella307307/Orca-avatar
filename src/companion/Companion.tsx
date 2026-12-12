// Direct imports, not the avatar index: that one also brings the router-bound FloatingMuse and the history store.
import { useAvatarEngine } from '../avatar/engine/controller';
import { MuseCanvasHost, MuseSurface } from '../avatar/MuseSurface';
import { useSpeech } from '../avatar/useSpeech';
import { useTwinName } from '../me/profile';
import s from './Companion.module.css';

/**
 * The floating companion, compact mode: her, her speech bubble, and a handle to
 * drag the window by. The handle stays clear of her, so clicking her still says hi.
 */
export function Companion() {
  const state = useAvatarEngine((e) => e.state);
  const speech = useSpeech();
  const twinName = useTwinName();
  return (
    <main className={s.companion} data-state={state} aria-label={`${twinName}, your digital twin`}>
      <div className={s.bubbleSlot} role="status" aria-live="polite">
        {speech && <p className={s.bubble}>{speech}</p>}
      </div>
      <div className={s.stage}>
        <MuseSurface framing="full" />
      </div>
      <div className={s.handle} title={`Drag to move ${twinName}`} />
      <MuseCanvasHost />
    </main>
  );
}
