import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { DesktopCapabilities } from '../../platform';
import type { ChatEvent, ChatLink } from '../../platform/contract';
import { fakeVoice, status } from '../../voice/testing';
import { ChatTab } from './ChatTab';

function desktopWith(entries: { id: string; kind: 'user' | 'reply'; text: string }[]) {
  const listeners = new Set<(event: ChatEvent) => void>();
  const sent: string[] = [];
  const chat: ChatLink = {
    view: async () => ({ entries, turn: null, closed: false, seq: 3 }),
    send: async (text) => (sent.push(text), { ok: true }),
    stop: async () => undefined,
    newChat: async () => undefined,
    deleteAll: async () => undefined,
    onEvent: (l) => (listeners.add(l), () => listeners.delete(l)),
  };
  const voice = fakeVoice(status({ phase: 'ready' }));
  const desktop = { chat, voice: voice.link, assistant: { status: async () => ({ provider: 'claude' }) } } as unknown as DesktopCapabilities;
  return { desktop, sent, voice, emit: (event: ChatEvent) => act(async () => listeners.forEach((l) => l(event))) };
}

const show = async (desktop: DesktopCapabilities) => {
  render(
    <MemoryRouter>
      <ChatTab desktop={desktop} twinName="Muse" />
    </MemoryRouter>,
  );
  await act(async () => undefined);
};

describe('the world’s chat tab', () => {
  it('shows the conversation the companion already holds, and what is said in it afterwards', async () => {
    const { desktop, emit } = desktopWith([{ id: '1.0', kind: 'user', text: 'What should I wear?' }]);
    await show(desktop);
    expect(screen.getByText('What should I wear?')).toBeTruthy();
    await emit({ type: 'thinking', entry: { id: '4.0', kind: 'user', text: 'Something pastel' }, newChat: false, seq: 4 });
    expect(screen.getByText('Something pastel')).toBeTruthy();
    await emit({ type: 'streaming', text: 'How about the lilac set?', seq: 5 });
    expect(screen.getByText('How about the lilac set?')).toBeTruthy();
  });

  it('sends from this window', async () => {
    const { desktop, sent } = desktopWith([]);
    await show(desktop);
    fireEvent.change(screen.getByLabelText('Message Muse'), { target: { value: 'Hello from the world' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await act(async () => undefined);
    expect(sent).toEqual(['Hello from the world']);
  });

  it('has the microphone here too', async () => {
    const { desktop, voice } = desktopWith([]);
    await show(desktop);
    fireEvent.click(screen.getByRole('button', { name: /talk to muse|listen|microphone|speak/i }));
    await act(async () => undefined);
    expect(voice.calls).toEqual(['listen']);
  });
});
