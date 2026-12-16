import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PRIVACY, PRIVACY_KEY } from '../../context/privacy';
import type { OrcaBridge } from '../../platform/contract';
import { createReplica } from '../../platform/replica';

async function mount(entries: Record<string, string>, turnOn?: () => void) {
  const storage = createReplica({ revision: 0, entries }, () => undefined);
  vi.resetModules();
  vi.doMock('../../platform/index', () => ({ platform: { kind: 'desktop', desktop: { storage, activity: { clearHistory: vi.fn() } } as unknown as OrcaBridge } }));
  const { ActivityPanel } = await import('./ActivityPanel');
  render(
    <MemoryRouter>
      <ActivityPanel modules={{ diary: 'Diary' }} turnOn={turnOn} />
    </MemoryRouter>,
  );
  await act(async () => undefined);
}

afterEach(() => vi.doUnmock('../../platform/index'));

describe('the activity tab on the desktop', () => {
  it('starts with recording off, says what turning it on keeps, and offers to', async () => {
    const turnOn = vi.fn();
    await mount({}, turnOn);
    const offer = screen.getByRole('status').textContent!;
    expect(offer).toMatch(/Recording is off/);
    for (const promise of ['generic labels of what you do in ORCA', 'on this computer', '14 days']) expect(offer).toContain(promise);
    for (const kept of ['the days you used ORCA', 'the areas you visited', 'what you tapped', 'how many dreams came true']) expect(offer).toContain(kept);
    fireEvent.click(screen.getByRole('button', { name: 'Turn on recording' }));
    expect(turnOn).toHaveBeenCalledTimes(1);
  });

  it('offers nothing while recording is on', async () => {
    await mount({ [PRIVACY_KEY]: JSON.stringify({ ...DEFAULT_PRIVACY, recording: true }) }, vi.fn());
    expect(screen.queryByRole('button', { name: 'Turn on recording' })).toBeNull();
    expect(screen.queryByText(/Recording is off/)).toBeNull();
  });
});
