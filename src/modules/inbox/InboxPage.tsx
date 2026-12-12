import { Button } from '../../design/ui';
import { platform } from '../../platform';
import p from '../pages.module.css';
import { RemindersSection } from './Reminders';
import { useNotifications } from './store';

const fmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function InboxPage() {
  const { items, markRead, markAllRead, clear } = useNotifications();
  return (
    <div className={p.page}>
      <header className={p.header}>
        <div>
          <div className={p.eyebrow}>Little notes</div>
          <h1 className={p.title}>Inbox 💌</h1>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button onClick={markAllRead} disabled={items.every((n) => n.read)}>Mark all read</Button>
          <Button variant="ghost" onClick={clear} disabled={items.length === 0}>Clear</Button>
        </div>
      </header>
      {/* A browser tab cannot fire a reminder once it is closed, so the web build offers none. */}
      {platform.kind === 'desktop' && <RemindersSection link={platform.desktop.reminders} />}
      {items.length === 0 ? (
        <div className={p.empty}>Nothing new — you’re all caught up ☁️</div>
      ) : (
        <ul className={p.list}>
          {items.map((n) => (
            <li key={n.id} className={`${p.row} ${n.read ? '' : p.unread}`}>
              <div className={p.rowTitle}>
                <strong>{n.title}</strong>
                <div className={p.muted}>{n.body}</div>
              </div>
              <span className={p.rowMeta}>{fmt.format(n.at)}</span>
              {!n.read && <Button variant="ghost" onClick={() => markRead(n.id)}>Mark read</Button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
