import { Link } from 'react-router-dom';
import { useActivityHistory, dayKey } from '../../activity/history';
import { Card } from '../../design/ui';
import p from '../pages.module.css';
import { useUnreadCount } from '../notifications/store';
import { useTasks } from '../tasks/store';

export default function HomePage() {
  const open = useTasks((s) => s.tasks.filter((t) => !t.done).length);
  const unread = useUnreadCount();
  const today = dayKey(Date.now());
  const todayCount = useActivityHistory((s) => s.entries.filter((e) => dayKey(e.at) === today).length);

  return (
    <div className={p.page}>
      <section className={p.hero}>
        <span className={p.eyebrow} style={{ color: 'var(--muse-glow)' }}>ORCA</span>
        <h1 className={p.title}>Good to see you.</h1>
        <p>Your workspace, with a digital twin who keeps you company. Muse reacts to what you do here and lives in her own little world.</p>
        <div>
          <Link to="/muse">Visit Muse’s world →</Link>
        </div>
      </section>
      <div className={p.grid}>
        <Card>
          <div className={p.eyebrow}>Open tasks</div>
          <div className={p.stat}>{open}</div>
          <Link to="/tasks">Go to tasks</Link>
        </Card>
        <Card>
          <div className={p.eyebrow}>Unread notifications</div>
          <div className={p.stat}>{unread}</div>
          <Link to="/notifications">See notifications</Link>
        </Card>
        <Card>
          <div className={p.eyebrow}>Activity today</div>
          <div className={p.stat}>{todayCount}</div>
          <Link to="/muse">Open timeline</Link>
        </Card>
      </div>
    </div>
  );
}
