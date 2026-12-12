import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMPANION_SHOWN_KEY, type OrcaBridge } from './contract';
import { createReplica } from './replica';
import type { Platform } from './platform';

async function hookOn(platform: Platform) {
  vi.resetModules();
  vi.doMock('./index', () => ({ platform }));
  const { useCompanionShown } = await import('./useCompanionShown');
  return renderHook(() => useCompanionShown());
}

afterEach(() => vi.doUnmock('./index'));

describe('useCompanionShown', () => {
  it('is false on the web', async () => {
    expect((await hookOn({ kind: 'web' })).result.current).toBe(false);
  });

  it('follows main on desktop: from the first snapshot, then each change', async () => {
    const storage = createReplica({ revision: 0, entries: { [COMPANION_SHOWN_KEY]: 'true' } }, () => undefined);
    const { result } = await hookOn({ kind: 'desktop', desktop: { storage } as unknown as OrcaBridge });
    expect(result.current).toBe(true);
    act(() => storage.applyRemote({ revision: 1, key: COMPANION_SHOWN_KEY, value: 'false' }));
    expect(result.current).toBe(false);
    act(() => storage.applyRemote({ revision: 2, key: COMPANION_SHOWN_KEY, value: 'true' }));
    expect(result.current).toBe(true);
  });
});
