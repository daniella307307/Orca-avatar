import { useState, type FormEvent } from 'react';
import { useCloset } from '../../wardrobe/closet';
import type { Collection, SavedOutfit } from '../../wardrobe/closetData';
import type { LookRef } from '../../wardrobe/looks';
import { getItem } from '../../wardrobe/registry';
import { SLOTS, type Outfit } from '../../wardrobe/types';
import c from './Closet.module.css';
import { useCompare } from './compare';
import { Dot } from './Dot';
import { useRunwayShow } from './runwayShow';

/** A little strip of the colours in an outfit, in slot order, without the base layer. */
function Palette({ outfit }: { outfit: Outfit }) {
  const colours = SLOTS.flatMap((slot) => {
    const w = outfit[slot];
    const item = w && getItem(w.item);
    return slot === 'base' || !w || !item ? [] : [(item.variants.find((v) => v.id === w.variant) ?? item.variants[0])?.colors ?? []];
  });
  return (
    <span className={c.palette} aria-hidden>
      {colours.map((cs, i) => (
        <Dot key={i} colors={cs} />
      ))}
    </span>
  );
}

/** A name you can rename in place. Enter saves, Escape cancels. */
function Name({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null)
    return (
      <>
        <span className={c.rowName}>{name}</span>
        <button type="button" className={c.mini} aria-label={`Rename ${name}`} onClick={() => setDraft(name)}>
          Rename
        </button>
      </>
    );
  const done = (e?: FormEvent) => {
    e?.preventDefault();
    onRename(draft);
    setDraft(null);
  };
  return (
    <form className={c.renameForm} onSubmit={done}>
      <input
        className={c.input}
        aria-label={`New name for ${name}`}
        value={draft}
        maxLength={40}
        autoFocus
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setDraft(null)}
      />
      <button type="submit" className={c.mini}>
        Save name
      </button>
    </form>
  );
}

function SavedRow({ outfit, collections }: { outfit: SavedOutfit; collections: readonly Collection[] }) {
  const { applySaved, renameOutfit, deleteOutfit, addToCollection } = useCloset.getState();
  return (
    <li className={c.row}>
      <div className={c.rowHead}>
        <Palette outfit={outfit.outfit} />
        <Name name={outfit.name} onRename={(n) => renameOutfit(outfit.id, n)} />
      </div>
      <div className={c.rowActions}>
        <button type="button" className={c.primary} onClick={() => applySaved(outfit.id)} aria-label={`Wear ${outfit.name}`}>
          Wear
        </button>
        {collections.length > 0 && (
          <select
            className={c.select}
            aria-label={`Add ${outfit.name} to a collection`}
            value=""
            onChange={(e) => e.target.value && addToCollection(e.target.value, outfit.id)}
          >
            <option value="">Add to…</option>
            {collections.map((col) => (
              <option key={col.id} value={col.id} disabled={col.outfitIds.includes(outfit.id)}>
                {col.name}
              </option>
            ))}
          </select>
        )}
        <button type="button" className={c.mini} aria-label={`Delete ${outfit.name}`} onClick={() => deleteOutfit(outfit.id)}>
          Delete
        </button>
      </div>
    </li>
  );
}

function CollectionBlock({ collection, saved }: { collection: Collection; saved: readonly SavedOutfit[] }) {
  const { renameCollection, deleteCollection, removeFromCollection, applySaved } = useCloset.getState();
  const walking = useRunwayShow((r) => r.lookCollection === collection.id);
  const setLookCollection = useRunwayShow((r) => r.setLookCollection);
  const members = collection.outfitIds.flatMap((id) => saved.find((o) => o.id === id) ?? []);
  return (
    <li className={c.collection}>
      <details>
        <summary>
          <span className={c.rowName}>{collection.name}</span>
          <span className={c.count}>{' · '}{members.length} {members.length === 1 ? 'look' : 'looks'}</span>
        </summary>
        <ul className={c.members} aria-label={`Looks in ${collection.name}`}>
          {members.map((o) => (
            <li key={o.id} className={c.member}>
              <Palette outfit={o.outfit} />
              <span className={c.rowName}>{o.name}</span>
              <button type="button" className={c.mini} aria-label={`Wear ${o.name} from ${collection.name}`} onClick={() => applySaved(o.id)}>
                Wear
              </button>
              <button type="button" className={c.mini} aria-label={`Remove ${o.name} from ${collection.name}`} onClick={() => removeFromCollection(collection.id, o.id)}>
                Remove
              </button>
            </li>
          ))}
          {members.length === 0 && <li className={c.note}>Empty. Use “Add to…” on a saved outfit.</li>}
        </ul>
        <div className={c.rowActions}>
          <button type="button" className={c.chip} aria-pressed={walking} onClick={() => setLookCollection(walking ? null : collection.id)}>
            Runway uses this collection
          </button>
          <Name name={collection.name} onRename={(n) => renameCollection(collection.id, n)} />
          <button type="button" className={c.mini} aria-label={`Delete collection ${collection.name}`} onClick={() => deleteCollection(collection.id)}>
            Delete
          </button>
        </div>
      </details>
    </li>
  );
}

const toRef = (value: string): LookRef => (value === 'current' ? { kind: 'current' } : { kind: 'saved', id: value.slice(6) });

function ComparePicker({ saved }: { saved: readonly SavedOutfit[] }) {
  const [left, setLeft] = useState('current');
  const [right, setRight] = useState('');
  const open = useCompare((s) => s.open);
  const rightValue = right || (saved[0] ? `saved:${saved[0].id}` : '');
  const options = (
    <>
      <option value="current">Wearing now</option>
      {saved.map((o) => (
        <option key={o.id} value={`saved:${o.id}`}>
          {o.name}
        </option>
      ))}
    </>
  );
  return (
    <section className={c.block} aria-label="Compare looks">
      <h3 className={c.blockTitle}>Compare looks</h3>
      <div className={c.compareRow}>
        <label className={c.fieldLabel}>
          Left look
          <select className={c.select} value={left} onChange={(e) => setLeft(e.target.value)}>
            {options}
          </select>
        </label>
        <label className={c.fieldLabel}>
          Right look
          <select className={c.select} value={rightValue} onChange={(e) => setRight(e.target.value)}>
            {saved.length === 0 && <option value="">Save an outfit first</option>}
            {options}
          </select>
        </label>
      </div>
      <button type="button" className={c.primary} disabled={!rightValue || left === rightValue} onClick={() => open(toRef(left), toRef(rightValue))}>
        Compare side by side
      </button>
    </section>
  );
}

/** Saved outfits, collections and the compare picker. */
export function OutfitsPanel() {
  const saved = useCloset((s) => s.saved);
  const collections = useCloset((s) => s.collections);
  const [name, setName] = useState('');
  const [collectionName, setCollectionName] = useState('');
  const submitOutfit = (e: FormEvent) => {
    e.preventDefault();
    useCloset.getState().saveOutfit(name);
    setName('');
  };
  const submitCollection = (e: FormEvent) => {
    e.preventDefault();
    useCloset.getState().createCollection(collectionName);
    setCollectionName('');
  };
  return (
    <div className={c.outfits}>
      <form className={c.block} onSubmit={submitOutfit} aria-label="Save this look">
        <h3 className={c.blockTitle}>Save this look</h3>
        <div className={c.inline}>
          <label className={c.fieldLabel}>
            Outfit name
            <input className={c.input} value={name} maxLength={40} placeholder="Sunday brunch" onChange={(e) => setName(e.target.value)} />
          </label>
          <button type="submit" className={c.primary}>
            Save outfit
          </button>
        </div>
      </form>

      <section className={c.block} aria-label="Saved outfits">
        <h3 className={c.blockTitle}>
          Outfits <span className={c.count}>{saved.length}</span>
        </h3>
        {saved.length === 0 ? (
          <p className={c.empty}>Nothing saved yet. Dress her up, give the look a name and keep it here.</p>
        ) : (
          <ul className={c.rows}>
            {saved.map((o) => (
              <SavedRow key={o.id} outfit={o} collections={collections} />
            ))}
          </ul>
        )}
      </section>

      <section className={c.block} aria-label="Collections">
        <h3 className={c.blockTitle}>
          Collections <span className={c.count}>{collections.length}</span>
        </h3>
        <form className={c.inline} onSubmit={submitCollection}>
          <label className={c.fieldLabel}>
            Collection name
            <input className={c.input} value={collectionName} maxLength={40} placeholder="Summer capsule" onChange={(e) => setCollectionName(e.target.value)} />
          </label>
          <button type="submit" className={c.primary}>
            Create collection
          </button>
        </form>
        {collections.length > 0 && (
          <ul className={c.rows}>
            {collections.map((col) => (
              <CollectionBlock key={col.id} collection={col} saved={saved} />
            ))}
          </ul>
        )}
        <p className={c.note}>On the runway, she changes into the next look in the chosen collection, or into your saved outfits in turn.</p>
      </section>

      <ComparePicker saved={saved} />
    </div>
  );
}
