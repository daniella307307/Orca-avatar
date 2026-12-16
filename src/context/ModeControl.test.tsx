import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MODE_KEY } from './model';
import type { ContextLink, OrcaBridge } from '../platform/contract';
import { createReplica } from '../platform/replica';

async function mount(initial: string | null) {
  const storage = createReplica({ revision: 0, entries: initial === null ? {} : { [MODE_KEY]: initial } }, () => undefined);
  const link = { setMode: vi.fn(async () => ({ ok: true as const, state: { mode: null } })) } as unknown as ContextLink;
  vi.resetModules();
  vi.doMock('../platform/index', () => ({ platform: { kind: 'desktop', desktop: { storage } as unknown as OrcaBridge } }));
  const { ModeControl } = await import('./ModeControl');
  render(<ModeControl link={link} />);
  return { storage, link };
}

const select = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'Mode' });

afterEach(() => vi.doUnmock('../platform/index'));

describe('the mode control', () => {
  it('shows the mode main holds, and follows its changes', async () => {
    const { storage } = await mount(JSON.stringify({ mode: 'studying', since: 1 }));
    expect(select().value).toBe('studying');
    act(() => storage.applyRemote({ revision: 1, key: MODE_KEY, value: JSON.stringify({ mode: 'relaxing', since: 2 }) }));
    expect(select().value).toBe('relaxing');
  });

  it('asks main for the mode picked, and for none', async () => {
    const { link } = await mount(null);
    expect(select().value).toBe('none');
    fireEvent.change(screen.getByRole('combobox', { name: 'Mode' }), { target: { value: 'coding' } });
    expect(link.setMode).toHaveBeenLastCalledWith('coding');
    fireEvent.change(screen.getByRole('combobox', { name: 'Mode' }), { target: { value: 'none' } });
    expect(link.setMode).toHaveBeenLastCalledWith(null);
  });
});
