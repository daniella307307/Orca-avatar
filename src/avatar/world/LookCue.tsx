import { useEffect, useRef, useState } from 'react';
import { useCloset } from '../../wardrobe/closet';
import { runwayLooks } from '../../wardrobe/looks';
import { getItem } from '../../wardrobe/registry';
import { sameOutfit, sanitize } from '../../wardrobe/resolver';
import { usePrefersReducedMotion } from '../three/capabilities';
import c from './Closet.module.css';
import { pickNextLook } from './runway';
import { useRunwayShow } from './runwayShow';

/**
 * At the turn of a runway show the sampler cues a new look. This applies the
 * next saved outfit (of the chosen collection, or all of them) and shows a
 * short sparkle. With reduced motion it only switches and says so.
 */
export function LookCue() {
  const cue = useRunwayShow((r) => r.lookCue);
  const reduced = usePrefersReducedMotion();
  const seen = useRef(cue);
  const [shown, setShown] = useState<{ cue: number; name: string } | null>(null);
  useEffect(() => {
    if (cue === seen.current) return;
    seen.current = cue;
    const { saved, collections, current, applySaved } = useCloset.getState();
    const looks = runwayLooks(saved, collections, useRunwayShow.getState().lookCollection);
    const next = pickNextLook(looks, (l) => sameOutfit(sanitize(l.outfit, getItem), current));
    if (!next) return;
    applySaved(next.id);
    setShown({ cue, name: next.name });
    const t = setTimeout(() => setShown(null), 2400);
    return () => clearTimeout(t);
  }, [cue]);
  return (
    <>
      {shown && !reduced && (
        <div key={shown.cue} className={c.sparkle} aria-hidden>
          <span>✦</span>
          <span>✧</span>
          <span>✦</span>
        </div>
      )}
      <div className={c.lookToast} role="status">
        {shown ? `Next look: ${shown.name}` : ''}
      </div>
    </>
  );
}
