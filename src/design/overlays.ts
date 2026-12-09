import { useEffect } from 'react';
import { create } from 'zustand';

/**
 * Every modal, drawer or sheet registers here while open. Floating chrome such
 * as the avatar steps aside whenever the count is non-zero.
 */
export const useOverlays = create<{ open: number }>(() => ({ open: 0 }));

export function useOverlayLayer(active: boolean) {
  useEffect(() => {
    if (!active) return;
    useOverlays.setState((s) => ({ open: s.open + 1 }));
    return () => useOverlays.setState((s) => ({ open: s.open - 1 }));
  }, [active]);
}
