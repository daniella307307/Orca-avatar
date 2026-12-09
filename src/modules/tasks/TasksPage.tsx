import { useCallback, useState, type FormEvent } from 'react';
import { Button, Dialog, TextField } from '../../design/ui';
import p from '../pages.module.css';
import { useTasks } from './store';

const fmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function TasksPage() {
  const { tasks, toggle, remove, add } = useTasks();
  const [creating, setCreating] = useState(false);
  const close = useCallback(() => setCreating(false), []);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const title = String(data.get('title') ?? '').trim();
    const due = String(data.get('due') ?? '');
    if (!title) return;
    add(title, due ? new Date(due).getTime() : null);
    close();
  };

  const sorted = [...tasks].sort((a, b) => Number(a.done) - Number(b.done) || (a.due ?? Infinity) - (b.due ?? Infinity));

  return (
    <div className={p.page}>
      <header className={p.header}>
        <div>
          <div className={p.eyebrow}>Module</div>
          <h1 className={p.title}>Tasks</h1>
        </div>
        <Button variant="primary" onClick={() => setCreating(true)}>New task</Button>
      </header>
      {sorted.length === 0 ? (
        <div className={p.empty}>No tasks yet. Add one and give it a due time to get a reminder.</div>
      ) : (
        <ul className={p.list}>
          {sorted.map((t) => (
            <li key={t.id} className={`${p.row} ${t.done ? p.done : ''}`}>
              <input className={p.check} type="checkbox" checked={t.done} onChange={() => toggle(t.id)} aria-label={`Mark “${t.title}” ${t.done ? 'not done' : 'done'}`} />
              <span className={p.rowTitle}>{t.title}</span>
              {t.due && <span className={p.rowMeta}>{fmt.format(t.due)}</span>}
              <Button variant="ghost" aria-label={`Delete “${t.title}”`} onClick={() => remove(t.id)}>✕</Button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={creating} title="New task" onClose={close}>
        <form onSubmit={submit}>
          <TextField label="Title" name="title" required maxLength={140} autoComplete="off" />
          <TextField label="Due (optional)" name="due" type="datetime-local" />
          <Button variant="primary" type="submit">Add task</Button>
        </form>
      </Dialog>
    </div>
  );
}
