import { create } from 'zustand';
import type { LookRef } from '../../wardrobe/looks';

/** Which two looks the stage is comparing, or null when it shows her world as usual. */
interface CompareStore {
  sides: readonly [LookRef, LookRef] | null;
  open: (left: LookRef, right: LookRef) => void;
  close: () => void;
}

export const useCompare = create<CompareStore>((set) => ({
  sides: null,
  open: (left, right) => set({ sides: [left, right] }),
  close: () => set({ sides: null }),
}));
