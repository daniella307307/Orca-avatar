import { useId, useState } from 'react';
import { AESTHETIC_LABELS, availableCategories, browsable, canRemove, categoryGlyph, categoryLabel, filterItems, itemGlyph, NO_FILTER, slotLabel, type BrowseFilter, type CategoryFilter } from '../../wardrobe/browse';
import { useCloset } from '../../wardrobe/closet';
import { getItems } from '../../wardrobe/registry';
import { AESTHETICS, type SlotId, type WardrobeItem } from '../../wardrobe/types';
import { ACHIEVEMENTS } from '../customization/achievements';
import { useMilestones } from '../customization/useMilestones';
import c from './Closet.module.css';
import { Dot } from './Dot';

const unlockName = (item: WardrobeItem) => ACHIEVEMENTS.find((a) => a.id === item.unlock)?.name;

function PieceCard({ item, onWorn }: { item: WardrobeItem; onWorn: (slot: SlotId) => void }) {
  const wornVariant = useCloset((s) => (s.current[item.slot]?.item === item.id ? s.current[item.slot]?.variant : undefined));
  const favourite = useCloset((s) => s.favourites.includes(item.id));
  const wear = useCloset((s) => s.wear);
  const remove = useCloset((s) => s.remove);
  const toggleFavourite = useCloset((s) => s.toggleFavourite);
  const { isUnlocked } = useMilestones();
  const hintId = useId();
  const open = isUnlocked(item);
  const worn = wornVariant !== undefined;
  const shown = item.variants.find((v) => v.id === wornVariant) ?? item.variants[0];
  const wash = shown?.colors[0] ?? '#e8defd';
  return (
    <li className={c.card} data-worn={worn} data-locked={!open} style={{ ['--wash' as string]: wash }}>
      <button
        type="button"
        className={c.cardMain}
        aria-pressed={worn}
        aria-label={item.name}
        aria-describedby={open ? undefined : hintId}
        disabled={!open}
        onClick={() => {
          if (worn && canRemove(item.slot)) remove(item.slot);
          else if (!worn) {
            wear(item.id);
            onWorn(item.slot);
          }
        }}
      >
        <span className={c.glyph} aria-hidden>
          {open ? itemGlyph(item) : '🔒'}
        </span>
        <span className={c.cardName}>{item.name}</span>
        <span className={c.cardSlot}>{slotLabel(item.slot)}</span>
      </button>
      {!open && (
        <span id={hintId} className={c.lock}>
          Unlocks with {unlockName(item) ?? 'a milestone'}
        </span>
      )}
      {worn && <span className={c.wornTag} aria-hidden>Wearing</span>}
      <button type="button" className={c.heart} aria-pressed={favourite} aria-label={`Favourite ${item.name}`} onClick={() => toggleFavourite(item.id)}>
        <span aria-hidden>{favourite ? '♥' : '♡'}</span>
      </button>
      {item.variants.length > 1 && (
        <div className={c.cardDots} role="group" aria-label={`${item.name} colours`}>
          {item.variants.map((v) => (
            <button
              key={v.id}
              type="button"
              className={c.miniDot}
              disabled={!open}
              aria-pressed={wornVariant === v.id}
              aria-label={`${item.name} in ${v.name}`}
              title={v.name}
              style={{ ['--dot' as string]: v.colors[0] }}
              onClick={() => {
                wear(item.id, v.id);
                onWorn(item.slot);
              }}
            >
              <Dot colors={v.colors} />
            </button>
          ))}
        </div>
      )}
    </li>
  );
}

/** Browse every piece: category chips, aesthetic filters and search. Clicking a piece puts it on her right away. */
export function PiecesBrowser({ onWorn }: { onWorn: (slot: SlotId) => void }) {
  const [filter, setFilter] = useState<BrowseFilter>(NO_FILTER);
  const favourites = useCloset((s) => s.favourites);
  const all = browsable(getItems());
  const categories = availableCategories(all);
  const shown = filterItems(all, filter, favourites);
  const hasPrivate = getItems().some((i) => i.source === 'private');
  const category = (value: CategoryFilter, label: string, glyph?: string) => (
    <button key={value} type="button" className={c.chip} aria-pressed={filter.category === value} onClick={() => setFilter({ ...filter, category: value })}>
      {glyph && <span aria-hidden>{glyph} </span>}
      {label}
    </button>
  );
  const toggleAesthetic = (a: (typeof AESTHETICS)[number]) =>
    setFilter({ ...filter, aesthetics: filter.aesthetics.includes(a) ? filter.aesthetics.filter((x) => x !== a) : [...filter.aesthetics, a] });
  return (
    <div className={c.browser}>
      <label className={c.search}>
        <span className={c.srOnly}>Search pieces</span>
        <span aria-hidden>🔎</span>
        <input type="search" placeholder="Search her wardrobe" value={filter.query} onChange={(e) => setFilter({ ...filter, query: e.target.value })} />
      </label>
      <div className={c.chipRow} role="group" aria-label="Category">
        {category('all', 'All')}
        {category('favourites', 'Favourites', '♥')}
        {categories.map((cat) => category(cat, categoryLabel(cat), categoryGlyph(cat)))}
      </div>
      <details className={c.aesthetics}>
        <summary>
          Aesthetic{filter.aesthetics.length > 0 && <span className={c.count}> · {filter.aesthetics.length} chosen</span>}
        </summary>
        <div className={c.chipRow} role="group" aria-label="Aesthetic">
          {AESTHETICS.map((a) => (
            <button key={a} type="button" className={c.chip} aria-pressed={filter.aesthetics.includes(a)} onClick={() => toggleAesthetic(a)}>
              {AESTHETIC_LABELS[a]}
            </button>
          ))}
        </div>
      </details>
      <ul className={c.cards} aria-label="Pieces">
        {shown.map((item) => (
          <PieceCard key={item.id} item={item} onWorn={onWorn} />
        ))}
      </ul>
      {shown.length === 0 && (
        <p className={c.empty}>
          {filter.category === 'favourites' && favourites.length === 0 ? 'Tap the ♡ on a piece to keep it here.' : 'Nothing matches yet. Try clearing a filter.'}
        </p>
      )}
      {!hasPrivate && (
        <aside className={c.boutiqueNote} aria-label="About her wardrobe">
          <strong>✦ A little secret</strong>
          <span>
            Her generated wardrobe lives only on this computer, in the <code>wardrobe-private/</code> folder, so a fresh copy of ORCA shows the built-in pieces.
          </span>
        </aside>
      )}
    </div>
  );
}
