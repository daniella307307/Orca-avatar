import { useCallback, useState, type FormEvent } from 'react';
import { Button, Dialog, TextField } from '../../design/ui';
import p from '../pages.module.css';
import { DREAM_MAX, useDreams } from './store';

export default function DreamsPage() {
  const { dreams, toggle, remove, add } = useDreams();
  const [wishing, setWishing] = useState(false);
  const close = useCallback(() => setWishing(false), []);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = String(new FormData(e.currentTarget).get('dream') ?? '').trim();
    if (!text) return;
    add(text);
    close();
  };

  const sorted = [...dreams].sort((a, b) => Number(a.done) - Number(b.done) || a.createdAt - b.createdAt);

  return (
    <div className={p.page}>
      <header className={p.header}>
        <div>
          <div className={p.eyebrow}>Wishes &amp; goals</div>
          <h1 className={p.title}>Dreams 🌠</h1>
        </div>
        <Button variant="primary" onClick={() => setWishing(true)}>Make a wish</Button>
      </header>
      {sorted.length === 0 ? (
        <div className={p.empty}>No dreams yet — wish for something ✨</div>
      ) : (
        <ul className={p.list}>
          {sorted.map((t) => (
            <li key={t.id} className={`${p.row} ${t.done ? p.done : ''}`}>
              <input className={p.check} type="checkbox" checked={t.done} onChange={() => toggle(t.id)} aria-label={`Mark “${t.text}” ${t.done ? 'not come true yet' : 'come true'}`} />
              <span className={p.rowTitle}>{t.text}</span>
              {t.done && <span aria-hidden>🌟</span>}
              <Button variant="ghost" aria-label={`Delete “${t.text}”`} onClick={() => remove(t.id)}>✕</Button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={wishing} title="Make a wish" onClose={close}>
        <form onSubmit={submit}>
          <TextField label="What do you dream of?" name="dream" required maxLength={DREAM_MAX} autoComplete="off" />
          <Button variant="primary" type="submit">Add dream</Button>
        </form>
      </Dialog>
    </div>
  );
}
