import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatLink, ContextLink, MemoryEditResult, MemoryLink, OrcaBridge } from '../platform/contract';
import { createReplica } from '../platform/replica';
import type { Memory } from './memory';
import { PRIVACY_KEY } from './privacy';

const at = (id: number, text: string, kind: Memory['kind']): Memory => ({ id, text, kind, createdAt: Date.UTC(2026, 11, 1), updatedAt: Date.UTC(2026, 11, 1) });

async function mount(initial: readonly Memory[], edit: (id: number, text: string) => MemoryEditResult = (id, text) => ({ ok: true, memory: at(id, text, 'fact') })) {
  const storage = createReplica({ revision: 0, entries: {} }, () => undefined);
  let listener: ((list: readonly Memory[]) => void) | null = null;
  const memory = {
    list: vi.fn(async () => initial),
    edit: vi.fn(async (id: number, text: string) => edit(id, text)),
    remove: vi.fn(async () => undefined),
    undo: vi.fn(async () => undefined),
    forgetAll: vi.fn(async () => undefined),
    onChange: (l: (list: readonly Memory[]) => void) => {
      listener = l;
      return () => (listener = null);
    },
  };
  const context = { set: vi.fn(async () => undefined), pause: vi.fn(async () => undefined), resume: vi.fn(async () => undefined) };
  const chat = { deleteAll: vi.fn(async () => undefined) };
  vi.resetModules();
  vi.doMock('../platform/index', () => ({ platform: { kind: 'desktop', desktop: { storage } as unknown as OrcaBridge } }));
  const { default: MemoryPage } = await import('./MemoryPage');
  render(
    <MemoryRouter>
      <MemoryPage memory={memory as unknown as MemoryLink} context={context as unknown as ContextLink} chat={chat as unknown as ChatLink} />
    </MemoryRouter>,
  );
  await act(async () => undefined);
  return { memory, context, chat, storage, push: (list: readonly Memory[]) => act(async () => listener?.(list)) };
}

afterEach(() => vi.doUnmock('../platform/index'));

const SOME = [at(1, 'Has a cat called Pixel', 'fact'), at(2, 'Likes oat milk', 'preference'), at(3, 'Sounded drained on Monday', 'mood')];

describe('the memory page', () => {
  it('groups memories by kind', async () => {
    await mount(SOME);
    expect(within(screen.getByRole('region', { name: 'Facts' })).getByText('Has a cat called Pixel')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Preferences' })).getByText('Likes oat milk')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Moods she guessed' })).getByText('Sounded drained on Monday')).toBeTruthy();
  });

  it('says plainly when there is nothing', async () => {
    await mount([]);
    expect(screen.getByText('She has not saved anything yet.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Forget everything…' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('edits a memory in place', async () => {
    const { memory } = await mount(SOME);
    fireEvent.click(screen.getByRole('button', { name: 'Edit: Likes oat milk' }));
    fireEvent.change(screen.getByLabelText('Memory text'), { target: { value: 'Likes oat milk in coffee' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await act(async () => undefined);
    expect(memory.edit).toHaveBeenCalledWith(2, 'Likes oat milk in coffee');
    expect(screen.queryByLabelText('Memory text')).toBeNull();
  });

  it('gives focus back to the memory’s Edit button when Save or Cancel ends the edit', async () => {
    await mount(SOME);
    const editButton = () => screen.getByRole('button', { name: 'Edit: Likes oat milk' });
    fireEvent.click(editButton());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(editButton());
    fireEvent.click(editButton());
    fireEvent.change(screen.getByLabelText('Memory text'), { target: { value: 'Likes oat milk in coffee' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await act(async () => undefined);
    expect(document.activeElement).toBe(editButton());
  });

  it('shows why an edit was refused and keeps the editor open', async () => {
    await mount(SOME, () => ({ ok: false, error: 'secret' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit: Likes oat milk' }));
    fireEvent.change(screen.getByLabelText('Memory text'), { target: { value: 'password is x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await act(async () => undefined);
    expect(screen.getByRole('alert').textContent).toMatch(/no passwords, keys or other secrets/);
    expect(screen.getByLabelText('Memory text')).toBeTruthy();
  });

  it('deletes one, and follows a change made elsewhere', async () => {
    const { memory, push } = await mount(SOME);
    expect(screen.getByText(/Editing or deleting one, pausing memory or forgetting everything ends your current chat with her, so nothing you took back is sent again, unless ORCA cannot save the end of the chat, as on a full disk, and restarts before it can\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete: Has a cat called Pixel' }));
    expect(memory.remove).toHaveBeenCalledWith(1);
    await push([SOME[1]!]);
    expect(screen.queryByText('Has a cat called Pixel')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Moods she guessed' })).toBeNull();
  });

  it('forgets everything only after a confirmation that says it cannot be undone', async () => {
    const { memory, chat } = await mount(SOME);
    fireEvent.click(screen.getByRole('button', { name: 'Forget everything…' }));
    const confirm = screen.getByRole('group', { name: 'Confirm forgetting everything' });
    expect(confirm.textContent).toMatch(/ends your current chat\. It cannot be undone/);
    expect(memory.forgetAll).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(memory.forgetAll).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Forget everything…' }));
    fireEvent.click(within(screen.getByRole('group', { name: 'Confirm forgetting everything' })).getByRole('button', { name: 'Forget everything' }));
    expect(memory.forgetAll).toHaveBeenCalledTimes(1);
    expect(chat.deleteAll).not.toHaveBeenCalled();
  });

  it('moves focus into the confirmation when it opens, and back to its button when cancelled', async () => {
    await mount(SOME);
    fireEvent.click(screen.getByRole('button', { name: 'Forget everything…' }));
    const confirm = screen.getByRole('group', { name: 'Confirm forgetting everything' });
    expect(confirm.contains(document.activeElement)).toBe(true);
    expect(screen.getByRole('group', { description: /It cannot be undone/ })).toBe(confirm);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Forget everything…' }));
  });

  it('after forgetting everything, moves focus to the message that she has nothing saved', async () => {
    const { push } = await mount(SOME);
    fireEvent.click(screen.getByRole('button', { name: 'Forget everything…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Forget everything' }));
    await push([]);
    expect(document.activeElement).toBe(screen.getByText('She has not saved anything yet.'));
  });

  it('also deletes every conversation when asked to in the confirmation, which starts unticked each time', async () => {
    const { memory, chat } = await mount(SOME);
    fireEvent.click(screen.getByRole('button', { name: 'Forget everything…' }));
    const also = screen.getByRole('checkbox', { name: 'Also delete all conversations' }) as HTMLInputElement;
    expect(also.checked).toBe(false);
    fireEvent.click(also);
    fireEvent.click(screen.getByRole('button', { name: 'Forget everything' }));
    expect(memory.forgetAll).toHaveBeenCalledTimes(1);
    expect(chat.deleteAll).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Forget everything…' }));
    expect((screen.getByRole('checkbox', { name: 'Also delete all conversations' }) as HTMLInputElement).checked).toBe(false);
  });

  it('says that the chat where she saved a memory and every chat the list went to keep its text, and both ways those chats are deleted', async () => {
    await mount(SOME);
    const kept = screen.getByText(/the chat where she saved it and every chat the list went to keep it until they are deleted/);
    expect(kept.textContent).toMatch(/Delete all conversations/);
    expect(kept.textContent).toMatch(/number of days set/);
  });

  it('pauses memory and switches mood guessing', async () => {
    const { context, storage } = await mount(SOME);
    fireEvent.click(within(screen.getByRole('group', { name: 'Pause memory' })).getByRole('button', { name: 'Pause until I resume' }));
    expect(context.pause).toHaveBeenCalledWith('memory', 'until-resumed');
    expect(screen.getByText(/from your next message the moods she kept are left out of what she is told/)).toBeTruthy();
    const guess = screen.getByRole('switch', { name: 'Let her guess my mood' }) as HTMLInputElement;
    expect(guess.checked).toBe(true);
    fireEvent.click(guess);
    expect(context.set).toHaveBeenCalledWith('guessMood', false);
    act(() => storage.applyRemote({ revision: 1, key: PRIVACY_KEY, value: JSON.stringify({ guessMood: false, memoryPause: { until: 'resumed' } }) }));
    expect((screen.getByRole('switch', { name: 'Let her guess my mood' }) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByText('Memory paused until you resume.')).toBeTruthy();
  });
});
