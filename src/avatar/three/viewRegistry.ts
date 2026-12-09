import { create } from 'zustand';

/** Hero views fill a large area and earn a full frame rate; mini views are thumbnails. */
export type ViewKind = 'hero' | 'mini';

/**
 * Counts mounted avatar views. The shared canvas stops its render loop when
 * none are mounted, and caps the frame rate when only small ones are.
 */
interface ViewRegistry {
  hero: number;
  mini: number;
  register(kind: ViewKind): () => void;
}

export const useViewRegistry = create<ViewRegistry>((set) => ({
  hero: 0,
  mini: 0,
  register: (kind) => {
    set((s) => ({ [kind]: s[kind] + 1 }));
    return () => set((s) => ({ [kind]: s[kind] - 1 }));
  },
}));
