import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Card, TextField } from '../design/ui';
import p from '../modules/pages.module.css';
import type { ShortcutError, ShortcutLink, ShortcutStatus } from '../platform/contract';
import s from './ShortcutPage.module.css';

const ERRORS: Readonly<Record<ShortcutError, string>> = {
  unavailable: 'The keyboard shortcut needs the installed ORCA on GNOME.',
  'bad-binding': 'Write the keys like <Super><Alt>o: Super, Control or Alt, then one key.',
  unreadable: 'GNOME’s list of custom shortcuts could not be read, so nothing was changed.',
  failed: 'GNOME did not take the change. Your other shortcuts were not touched.',
};

/**
 * The confirmation for option C: a GNOME custom shortcut that runs `orca --toggle`.
 * It says exactly what will change, lets the keys be edited, and writes nothing
 * until the button is pressed. Desktop app only.
 */
export default function ShortcutPage({ link }: { link: ShortcutLink }) {
  const navigate = useNavigate();
  const [status, setStatus] = useState<ShortcutStatus | null>(null);
  const [error, setError] = useState<ShortcutError | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    void link.status().then((next) => current && setStatus(next));
    return () => {
      current = false;
    };
  }, [link]);

  const run = async (change: () => ReturnType<ShortcutLink['remove']>) => {
    setBusy(true);
    const result = await change();
    setBusy(false);
    if (result.ok) {
      setStatus(result.status);
      setError(null);
    } else setError(result.error);
  };

  const confirm = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const keys = String(new FormData(e.currentTarget).get('binding') ?? '');
    void run(() => link.install(keys));
  };

  return (
    <div className={p.page}>
      <header className={p.header}>
        <div>
          <div className={p.eyebrow}>Desktop</div>
          <h1 className={p.title}>Keyboard shortcut ⌨️</h1>
        </div>
      </header>
      {status === null ? null : !status.available ? (
        <div className={p.empty}>{status.reason}</div>
      ) : (
        <Card className={s.card}>
          {status.binding === null ? (
            <p>Press one key combination anywhere on your desktop to show or hide her. ORCA asks first, because this changes a GNOME setting.</p>
          ) : (
            <p className={s.current}>
              Set up: <kbd>{status.binding}</kbd> shows or hides her. You can change the keys or remove it.
            </p>
          )}
          <div>
            <h2 className={p.sectionTitle}>What {status.binding === null ? 'will change' : 'ORCA changed'}</h2>
            <ul className={s.changes}>
              <li>One custom shortcut in GNOME Settings, Keyboard, Custom Shortcuts.</li>
              <li>Name: <code>{status.name}</code></li>
              <li>Command: <code>{status.command}</code></li>
              <li>Stored at <code>{status.path}</code>. Your other custom shortcuts stay as they are.</li>
              <li>To undo it: Remove keyboard shortcut in the tray, here, or in GNOME Settings.</li>
            </ul>
          </div>
          <form onSubmit={confirm}>
            <TextField
              label="Keys (GNOME writes them like <Super><Alt>o)"
              name="binding"
              required
              defaultValue={status.binding ?? status.suggested}
              autoComplete="off"
              spellCheck={false}
            />
            <div className={s.actions}>
              <Button variant="primary" type="submit" disabled={busy}>
                {status.binding === null ? 'Create shortcut' : 'Change keys'}
              </Button>
              {status.binding === null ? (
                <Button variant="ghost" onClick={() => void navigate('/')}>Cancel</Button>
              ) : (
                <Button disabled={busy} onClick={() => void run(() => link.remove())}>Remove keyboard shortcut</Button>
              )}
            </div>
          </form>
          {error && <p role="alert" className={s.error}>{ERRORS[error]}</p>}
        </Card>
      )}
    </div>
  );
}
