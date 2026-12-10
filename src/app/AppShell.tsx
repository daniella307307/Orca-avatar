import { useEffect } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { activityBus } from '../activity/bus';
import { FloatingMuse, MuseCanvasHost } from '../avatar';
import { useUnreadCount } from '../modules/inbox/store';
import { useName, useTwinName } from '../me/profile';
import { moduleForPath, MODULES } from './modules';
import s from './AppShell.module.css';

function useRouteActivity() {
  const { pathname } = useLocation();
  const module = moduleForPath(pathname)?.id;
  useEffect(() => {
    if (module) activityBus.emit({ type: 'route.changed', module });
  }, [module]);
}

export function AppShell() {
  useRouteActivity();
  const unread = useUnreadCount();
  const name = useName();
  const twinName = useTwinName();
  return (
    <div className={s.shell}>
      <nav className={s.sidebar} aria-label="Main">
        <div className={s.brand}>
          <span className={s.brandMark} aria-hidden>✦</span>
          <span className={s.brandText}>{name ? `${name}’s ORCA` : 'ORCA ✦ you'}</span>
        </div>
        {MODULES.map((m) => (
          <NavLink key={m.id} to={m.path} end={m.path === '/'} className={({ isActive }) => `${s.link} ${isActive ? s.active : ''} ${m.id === 'muse' ? s.museLink : ''}`}>
            <span className={s.icon} aria-hidden>{m.icon}</span>
            {m.id === 'muse' ? (
              <>
                <span className={s.linkText}>{twinName}</span>
                <span className={s.suffix}>’s world</span>
              </>
            ) : (
              m.label
            )}
            {m.id === 'inbox' && unread > 0 && <span className={s.badge} aria-label={`${unread} unread`}>{unread}</span>}
          </NavLink>
        ))}
      </nav>
      <main className={s.main}>
        <Outlet />
      </main>
      <FloatingMuse twinName={twinName} />
      <MuseCanvasHost />
    </div>
  );
}
