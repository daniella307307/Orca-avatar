import { canRemove, slotLabel } from '../../wardrobe/browse';
import { useCloset } from '../../wardrobe/closet';
import { getItem } from '../../wardrobe/registry';
import { SLOTS, type SlotId } from '../../wardrobe/types';
import c from './Closet.module.css';
import { Dot, swatchBackground } from './Dot';

/** What she is wearing, one chip per worn slot, with a colourway picker for the selected piece. */
export function WearingStrip({ selected, onSelect }: { selected: SlotId | null; onSelect: (slot: SlotId | null) => void }) {
  const current = useCloset((s) => s.current);
  const remove = useCloset((s) => s.remove);
  const setVariant = useCloset((s) => s.setVariant);
  const worn = SLOTS.flatMap((slot) => {
    const w = current[slot];
    const item = w && getItem(w.item);
    return w && item ? [{ slot, item, variant: item.variants.find((v) => v.id === w.variant) }] : [];
  });
  const picked = worn.find((w) => w.slot === selected);
  return (
    <section className={c.wearing} aria-label="Wearing now">
      <div className={c.title}>
        Wearing now <span className={c.count}>{worn.length} pieces</span>
      </div>
      <ul className={c.wornList} aria-label="Worn pieces">
        {worn.map(({ slot, item, variant }) => (
          <li key={slot} className={c.wornChip} data-selected={selected === slot}>
            <button type="button" className={c.wornMain} aria-pressed={selected === slot} aria-label={`${item.name}, ${slotLabel(slot)}`} onClick={() => onSelect(selected === slot ? null : slot)}>
              <Dot colors={variant?.colors ?? []} />
              <span className={c.wornName}>{item.name}</span>
            </button>
            {canRemove(slot) && (
              <button type="button" className={c.wornRemove} aria-label={`Take off ${item.name}`} onClick={() => remove(slot)}>
                <span aria-hidden>✕</span>
              </button>
            )}
          </li>
        ))}
      </ul>
      {picked && picked.item.variants.length > 1 && (
        <div className={c.picker} role="group" aria-label={`Colours for ${picked.item.name}`}>
          {picked.item.variants.map((v) => (
            <button key={v.id} type="button" className={c.pickDot} style={{ background: swatchBackground(v.colors) }} aria-pressed={picked.variant?.id === v.id} aria-label={v.name} title={v.name} onClick={() => setVariant(picked.slot, v.id)} />
          ))}
        </div>
      )}
    </section>
  );
}
