import { useEffect, useState, type FormEvent } from 'react';
import { activityBus } from '../../activity/bus';
import { Button, Card } from '../../design/ui';
import p from '../pages.module.css';
import d from './diary.module.css';
import { DIARY_MAX, STICKERS, useDiary, type DiaryEntry, type Sticker } from './store';

const fmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function DiaryPage() {
  const entries = useDiary((s) => s.entries);
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <div className={p.page}>
      <header className={p.header}>
        <div>
          <div className={p.eyebrow}>Just for you</div>
          <h1 className={p.title}>Diary 📖</h1>
        </div>
      </header>
      <Composer />
      {entries.length === 0 ? (
        <div className={p.empty}>Your diary is a blank page. Write the first line ✨</div>
      ) : (
        <ul className={p.list}>
          {entries.map((e) => (
            <Entry key={e.id} entry={e} open={openId === e.id} onToggle={() => setOpenId(openId === e.id ? null : e.id)} />
          ))}
        </ul>
      )}
    </div>
  );
}

function Composer() {
  const add = useDiary((s) => s.add);
  const [text, setText] = useState('');
  const [sticker, setSticker] = useState<Sticker>(STICKERS[0]);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    add(text, sticker);
    setText('');
  };
  return (
    <Card>
      <form onSubmit={submit} className={d.composer}>
        <label className={d.label}>
          <span>Dear diary…</span>
          <textarea className={d.textarea} value={text} maxLength={DIARY_MAX} rows={4} onChange={(e) => setText(e.target.value)} placeholder="What’s on your mind today?" />
        </label>
        <div role="group" aria-label="Pick a sticker" className={d.stickers}>
          {STICKERS.map((s) => (
            <button key={s} type="button" className={d.sticker} aria-pressed={sticker === s} aria-label={`Sticker ${s}`} onClick={() => setSticker(s)}>
              {s}
            </button>
          ))}
        </div>
        <Button variant="primary" type="submit" disabled={!text.trim()}>Save entry</Button>
      </form>
    </Card>
  );
}

function Entry({ entry, open, onToggle }: { entry: DiaryEntry; open: boolean; onToggle: () => void }) {
  const remove = useDiary((s) => s.remove);
  // Reading an old entry is the one diary moment the avatar hears about, and only as "reading".
  useEffect(() => {
    if (!open) return;
    activityBus.emit({ type: 'reading.started' });
    return () => activityBus.emit({ type: 'reading.ended' });
  }, [open]);
  return (
    <li className={`${p.row} ${d.entry}`}>
      <span className={d.entrySticker} aria-hidden>{entry.sticker}</span>
      <div className={p.rowTitle}>
        <div className={p.rowMeta}>{fmt.format(entry.at)}</div>
        <p className={open ? d.full : d.preview}>{entry.text}</p>
      </div>
      <Button variant="ghost" aria-expanded={open} onClick={onToggle}>{open ? 'Close' : 'Read'}</Button>
      <Button variant="ghost" aria-label={`Delete the entry from ${fmt.format(entry.at)}`} onClick={() => remove(entry.id)}>✕</Button>
    </li>
  );
}
