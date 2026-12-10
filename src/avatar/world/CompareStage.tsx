import { useEffect } from 'react';
import { useCloset } from '../../wardrobe/closet';
import { resolveLook, type LookRef } from '../../wardrobe/looks';
import { MuseSurface } from '../MuseSurface';
import c from './Closet.module.css';
import { useCompare } from './compare';

/** Two looks side by side, each its own view of the one canvas. Stacks on narrow screens. */
export function CompareStage({ sides }: { sides: readonly [LookRef, LookRef] }) {
  const current = useCloset((s) => s.current);
  const saved = useCloset((s) => s.saved);
  const close = useCompare((s) => s.close);
  const looks = sides.map((side) => resolveLook(side, current, saved));
  const missing = looks.some((l) => l === null);
  // A saved outfit deleted mid-compare ends the compare.
  useEffect(() => {
    if (missing) close();
  }, [missing, close]);
  return (
    <>
      <div className={c.compare} role="group" aria-label="Compare looks">
        {looks.map((look, i) =>
          look ? (
            <figure key={i} className={c.side}>
              <div className={c.sideView}>
                <MuseSurface framing="full" interactive={false} outfit={look.outfit} />
              </div>
              <figcaption className={c.sideLabel}>{look.label}</figcaption>
            </figure>
          ) : null,
        )}
      </div>
      <button type="button" className={c.exit} onClick={close}>
        <span aria-hidden>✕</span> Exit compare
      </button>
    </>
  );
}
