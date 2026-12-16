import { render, screen } from '@testing-library/react';
import type { Share } from '../context/share';
import type { Platform } from '../platform';
import type { ShareLink } from '../platform/contract';
import { createReplica } from '../platform/replica';

vi.mock('../avatar/MuseSurface', () => ({ MuseSurface: () => null, MuseCanvasHost: () => null }));
vi.mock('./chat/ChatPanel', async (importOriginal) => ({ ...(await importOriginal<typeof import('./chat/ChatPanel')>()), ChatPanel: () => <section aria-label="Chat" /> }));

const share: Share = { id: 1, language: 'typescript', lines: 3, text: 'const a = 1;\nconst b = 2;\nconst c = 3;' };

async function showCompanion(waiting: Share | null) {
  const listeners = new Set<(pending: Share | null) => void>();
  const link: ShareLink = {
    pending: async () => waiting,
    discard: async () => undefined,
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const expanded: boolean[] = [];
  const desktop = {
    storage: createReplica({ revision: 0, entries: {} }, () => undefined),
    companion: { setExpanded: async (next: boolean) => void expanded.push(next), openWorld: async () => undefined },
    voice: { status: () => new Promise(() => undefined), onChange: () => () => undefined },
    onSay: () => () => undefined,
    share: link,
  };
  vi.resetModules();
  vi.doMock('../platform', () => ({ platform: { kind: 'desktop', desktop } as unknown as Platform }));
  const { Companion } = await import('./Companion');
  render(<Companion />);
  return { expanded, arrive: (next: Share) => listeners.forEach((listener) => listener(next)) };
}

afterEach(() => vi.doUnmock('../platform'));

describe('the companion page', () => {
  it('opens the chat when text from VS Code was already waiting as the window opened', async () => {
    const { expanded } = await showCompanion(share);
    expect(await screen.findByLabelText('Chat')).toBeTruthy();
    expect(expanded).toEqual([true]);
  });

  it('stays compact when nothing is waiting', async () => {
    const { expanded } = await showCompanion(null);
    expect(await screen.findByRole('button', { name: /^Chat with/ })).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByLabelText('Chat')).toBeNull();
    expect(expanded).toEqual([]);
  });

  it('opens the chat when text arrives while it is open', async () => {
    const { expanded, arrive } = await showCompanion(null);
    await screen.findByRole('button', { name: /^Chat with/ });
    arrive(share);
    expect(await screen.findByLabelText('Chat')).toBeTruthy();
    expect(expanded).toEqual([true]);
  });
});
