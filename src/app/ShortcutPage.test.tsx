import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { ShortcutLink, ShortcutStatus } from '../platform/contract';
import ShortcutPage from './ShortcutPage';

const ready = (binding: string | null): ShortcutStatus => ({
  available: true,
  name: 'ORCA companion',
  command: '/opt/ORCA/orca --ozone-platform=x11 --toggle',
  path: '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/orca/',
  binding,
  suggested: '<Super><Alt>o',
});

function fakeShortcut(initial: ShortcutStatus) {
  const calls: string[] = [];
  let status = initial;
  const link: ShortcutLink = {
    status: async () => status,
    install: async (binding) => {
      calls.push(`install ${binding}`);
      if (!binding.startsWith('<')) return { ok: false, error: 'bad-binding' };
      status = ready(binding);
      return { ok: true, status };
    },
    remove: async () => {
      calls.push('remove');
      status = ready(null);
      return { ok: true, status };
    },
  };
  return { link, calls };
}

const show = async (link: ShortcutLink) => {
  render(
    <MemoryRouter initialEntries={['/shortcut']}>
      <Routes>
        <Route path="/shortcut" element={<ShortcutPage link={link} />} />
        <Route path="/" element={<p>home</p>} />
      </Routes>
    </MemoryRouter>,
  );
  await act(async () => undefined);
};
const keys = () => screen.getByLabelText(/^Keys/) as HTMLInputElement;

describe('the shortcut confirmation', () => {
  it('says exactly what will change, and writes nothing until confirmed', async () => {
    const { link, calls } = fakeShortcut(ready(null));
    await show(link);
    expect(screen.getByText('ORCA companion')).toBeTruthy();
    expect(screen.getByText('/opt/ORCA/orca --ozone-platform=x11 --toggle')).toBeTruthy();
    expect(screen.getByText('/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/orca/')).toBeTruthy();
    expect(keys().value).toBe('<Super><Alt>o');
    expect(calls).toEqual([]);

    fireEvent.change(keys(), { target: { value: '<Control><Alt>k' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create shortcut' }));
    await act(async () => undefined);
    expect(calls).toEqual(['install <Control><Alt>k']);
    expect(screen.getByText('<Control><Alt>k', { selector: 'kbd' })).toBeTruthy();
  });

  it('cancel leaves without writing', async () => {
    const { link, calls } = fakeShortcut(ready(null));
    await show(link);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('home')).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it('when set up, offers to change the keys or remove it', async () => {
    const { link, calls } = fakeShortcut(ready('<Super><Alt>o'));
    await show(link);
    expect(keys().value).toBe('<Super><Alt>o');
    fireEvent.click(screen.getByRole('button', { name: 'Remove keyboard shortcut' }));
    await act(async () => undefined);
    expect(calls).toEqual(['remove']);
    expect(screen.getByRole('button', { name: 'Create shortcut' })).toBeTruthy();
  });

  it('says why main refused the keys', async () => {
    const { link } = fakeShortcut(ready(null));
    await show(link);
    fireEvent.change(keys(), { target: { value: 'o' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create shortcut' }));
    await act(async () => undefined);
    expect(screen.getByRole('alert').textContent).toMatch(/Super, Control or Alt/);
  });

  it('shows why it is unavailable, with nothing to press', async () => {
    const { link } = fakeShortcut({ available: false, reason: 'The keyboard shortcut needs the installed app.' });
    await show(link);
    expect(screen.getByText('The keyboard shortcut needs the installed app.')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
