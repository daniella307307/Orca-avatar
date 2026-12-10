# 0003. Closet and try-on

Status: accepted

## Decision

The closet (`src/wardrobe/closet.ts`) is the single source of truth for what she wears. `current` is an `Outfit` (slot to item and variant). Every change goes through the pure resolver (`resolver.ts`) and is one undoable step.

- **Resolver rules.** `wear` removes every worn item whose slot or covers overlap the new item's slot plus covers, in both directions (a dress clears top and bottom, a top clears a dress). Required slots (`base`, `hair`) are only replaced by an item of their own slot. `remove` is a no-op for required slots. `sanitize` drops unknown items, wrong-slot items and unknown variants, re-resolves clashes and refills required slots from `DEFAULT_OUTFIT`.
- **State.** `current`, `history` (undo, cap 50), `future` (redo), `saved` outfits, `collections` of saved outfit ids, `favourites`. Persisted under `orca.closet.v1`, version 1, sanitized on load.
- **Migration.** On first run the legacy `orca.muse.v1` look maps into `current`: outfit colour picks the colourway of the stand-in dress and shoes, jewelry and accessory ids map to the built-in pieces of the same name.
- **Milestones.** Every real wardrobe change bumps `lookChanges`, so the Stylist milestone counts it.
- **Compare.** The stage shows two `MuseView`s, each with its own `outfit` prop. Runway next-look is a pure cue in the show machine (`nextLook`, `glow`) and the world applies the next saved outfit of the chosen collection, or all saved outfits.

## Consequences

The legacy `AvatarLook` outfit, shoes, jewelry, accessory and hair-style fields are no longer written by the UI. They stay until the renderer branch merges, then they can be deleted.
