# 0012. Her wardrobe tools

Status: accepted

## Context

Plan section 2.7 lists two wardrobe tools for her chat, `try_item` and `wear_saved_outfit`. Asking her to try something on, or to wear a saved outfit, should change what she wears in the world window and on the companion.

Tools run in main ([ADR 0005](0005-conversation-engine.md)). What she wears lives in the closet store (`src/wardrobe/closet.ts`, [ADR 0003](0003-closet-and-try-on.md)), a zustand store in each window, persisted under `orca.closet.v1`. On desktop that key is a row in main's SQLite `kv` table, and main is its single writer ([ADR 0004](0004-shared-state.md)): every window reads a copy, and a key main changes is sent to every window, whose store rehydrates. The dreams tools already work this way (`desktop/src/assistant/dreams.ts`): main reads the persisted value, changes it through the page's own parser, and writes it back with `hub.update`.

## Decision

**The closet stays where it is.** `orca.closet.v1` remains a shared key that pages write. The tools edit it from main with `hub.update`, as the dreams tools edit `orca.dreams.v1`. No key becomes main-owned and no new channel is added. Both windows already follow the key, so the world and the companion change outfit with no renderer change.

**One model, two writers.** The closet's data and its pure steps move out of the store module, so main can use them without creating a zustand store:

```ts
// src/wardrobe/closetData.ts (pure, no zustand, no window)
export interface SavedOutfit { readonly id: string; readonly name: string; readonly outfit: Outfit; readonly createdAt: number }
export interface Collection { readonly id: string; readonly name: string; readonly outfitIds: readonly string[] }
export interface ClosetData { current: Outfit; history: Outfit[]; future: Outfit[]; saved: SavedOutfit[]; collections: Collection[]; favourites: ItemId[] }
export function parseCloset(raw: unknown, legacy: LegacyOutfit | null, lookup: ItemLookup): ClosetData;
/** Moves to `next` as one undoable step. Null when `next` is what she already wears. */
export function step(closet: ClosetData, next: Outfit): Pick<ClosetData, 'current' | 'history' | 'future'> | null;
```

The store's actions and main's editor both call `step`, so a change made in chat is one undoable step in the wardrobe, exactly like a click.

**The catalogue in main is the page's catalogue.** `src/wardrobe/registry.ts` keeps the private items: an `import.meta.glob` over the gitignored `wardrobe-private/items/`, resolved when Vite builds the bundle. Main's bundle is also built by Vite (`desktop/build.mjs`), so main imports the same registry and gets the same items from the same build: the public catalogue alone in a fresh clone, and the private items when they are there. The built-in items and `DEFAULT_OUTFIT` move to `src/wardrobe/builtins.ts`, which the resolver imports, so the resolver and the closet model no longer pull in the private folder. Only `main.ts` and the renderer import the registry, which is why `desktop/tsconfig.json` lists the wardrobe files main now reaches and adds the `vite/client` types for the glob. `LegacyOutfit`, the one type the closet model took from the Muse preferences store, moves to `src/wardrobe/types.ts` for the same reason. The assistant and its tests get the catalogue as a dependency, so no test reads a private item.

**The editor.** `desktop/src/assistant/wardrobe.ts` mirrors `dreams.ts`:

```ts
export interface WardrobeEditorDeps {
  readonly items: readonly WardrobeItem[];
  readonly read: (key: string) => string | null;
  /** Main's write of a whole value, sent to every window. */
  readonly write: (key: string, value: string) => void;
}
export type TryItemResult =
  | { readonly ok: true; readonly item: string; readonly changed: boolean; readonly wearing: readonly string[] }
  | { readonly ok: false; readonly error: 'not-found'; readonly items: readonly string[] }
  | { readonly ok: false; readonly error: 'ambiguous'; readonly candidates: readonly string[] }
  | { readonly ok: false; readonly error: 'locked'; readonly item: string; readonly milestone: string };
export type WearSavedResult =
  | { readonly ok: true; readonly outfit: string; readonly changed: boolean; readonly wearing: readonly string[] }
  | { readonly ok: false; readonly error: 'not-found'; readonly outfits: readonly string[] }
  | { readonly ok: false; readonly error: 'ambiguous'; readonly candidates: readonly string[] };
export interface WardrobeEditor { tryItem(query: string): TryItemResult; wearSaved(query: string): WearSavedResult }
```

- Names are matched as `complete_dream` matches dreams: an exact name ignoring case and spacing, else the one name whose words contain the query's words in order. A saved outfit also matches its id. Several matches are listed; no match lists every name she could pick.
- Her results carry item names and saved-outfit names only. No ids, colours, recipes or other item data.
- `try_item` puts the item on as the Pieces browser does: the item's first colourway, clashing pieces off, one undoable step. An item already worn stays as it is (`changed: false`); the tool never takes anything off. A locked item is refused, as the browser disables it. Locks are computed from the same stats the page uses: history (`orca.activity.v1`) and the Muse preferences (`orca.muse.v1`).
- **No separate try-on.** The wardrobe draws no line between trying and wearing: every change is worn at once and undoable. So the result says what she now wears, and the tool's description tells her that Undo in the wardrobe takes it back.
- A change that happened bumps `lookChanges` in `orca.muse.v1`, as every wardrobe change does (ADR 0003), so the Stylist milestone counts it. When that value was never stored there is nothing to bump, and it is left alone.
- No closet stored means no window has written one yet. Main reads it with `parseCloset(null, null)`, the default outfit, and writes only `current`, `history` and `future` into the stored value, keeping every other field as stored.

**Web build.** The browser has no main process and no chat tools. Its closet store keeps the same key, actions and behaviour; only imports move.

## Rejected alternatives

| Alternative | Why not |
|---|---|
| Make `orca.closet.v1` main-owned and send the wardrobe UI's changes to main as intents | A second path for every closet action, and the browser build would need its own. ADR 0004 rejected this shape for all stores. |
| Main asks a window to make the change | Which window, and what if none answers? The tool could not report what happened, and a window could apply it twice. |
| Windows send their catalogue to main | A new channel for data main can build itself from the same source. |
| A separate try-on state that is not saved | The wardrobe has none, and both windows would need to share it. |

## Consequences and limits

- A window that writes the closet in the same few milliseconds as a tool keeps the write main receives last (ADR 0004, same-store race). The tool's change can be lost that way.
- Main and the pages must come from the same build to share the catalogue. `npm run desktop:build` builds both. A saved outfit holding an item main does not know is sanitized as the page would.
- Adding two tools changes the frozen prefix, so the next message after the update starts a new conversation (ADR 0005).
