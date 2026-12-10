import { useState, type KeyboardEvent } from 'react';
import { useCloset } from '../../wardrobe/closet';
import type { SlotId } from '../../wardrobe/types';
import { BasicsPanel } from './BasicsPanel';
import c from './Closet.module.css';
import { OutfitsPanel } from './OutfitsPanel';
import { PiecesBrowser } from './PiecesBrowser';
import { WearingStrip } from './WearingStrip';

type View = 'pieces' | 'outfits' | 'me';
const VIEWS: { id: View; label: string }[] = [
  { id: 'pieces', label: 'Pieces' },
  { id: 'outfits', label: 'Outfits' },
  { id: 'me', label: 'Her look' },
];

/** The try-on panel: what she wears, a boutique to browse, saved outfits and the basics. */
export function WardrobePanel() {
  const [view, setView] = useState<View>('pieces');
  const [selected, setSelected] = useState<SlotId | null>(null);
  const canUndo = useCloset((s) => s.history.length > 0);
  const canRedo = useCloset((s) => s.future.length > 0);
  const undo = useCloset((s) => s.undo);
  const redo = useCloset((s) => s.redo);
  // Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z while focus is in the panel. Text fields keep their own undo.
  const onKeyDown = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || t.closest('input, textarea, select')) return;
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
  };
  return (
    <div className={c.panel} onKeyDown={onKeyDown}>
      <div className={c.toolbar} role="toolbar" aria-label="History">
        <button type="button" className={c.tool} disabled={!canUndo} onClick={undo}>
          <span aria-hidden>↶</span> Undo
        </button>
        <button type="button" className={c.tool} disabled={!canRedo} onClick={redo}>
          <span aria-hidden>↷</span> Redo
        </button>
      </div>
      <WearingStrip selected={selected} onSelect={setSelected} />
      <div className={c.views} role="group" aria-label="Wardrobe sections">
        {VIEWS.map((v) => (
          <button key={v.id} type="button" className={c.view} aria-pressed={view === v.id} onClick={() => setView(v.id)}>
            {v.label}
          </button>
        ))}
      </div>
      <div className={c.scroll}>
        {view === 'pieces' && <PiecesBrowser onWorn={setSelected} />}
        {view === 'outfits' && <OutfitsPanel />}
        {view === 'me' && <BasicsPanel />}
      </div>
    </div>
  );
}
