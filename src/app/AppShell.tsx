import { useEffect } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { activityBus } from '../activity/bus';
import { FloatingMuse, MuseCanvasHost } from '../avatar';
import { FocusLine } from '../focus/FocusLine';
import focusStyles from '../focus/Focus.module.css';
import { platform } from '../platform';
import { useUnreadCount } from '../modules/inbox/store';
import { useName, useTwinName } from '../me/profile';
import { useCompanionShown } from '../platform/useCompanionShown';
import { moduleForPath, MODULES } from './modules';
import s from './AppShell.module.css';

/** Desktop-only pages. They are settings, not places, so they stay out of MODULES and the activity timeline. */
const DESKTOP_PAGES = [
  { path: '/voice', label: 'Voice', icon: '🎙️' },
  { path: '/focus', label: 'Focus', icon: '⏳' },
  { path: '/memory', label: 'Memory', icon: '🧠' },
  { path: '/privacy', label: 'Privacy', icon: '🔒' },
] as const;

const world = MODULES.find((m) => m.id === 'muse')!;
const places = MODULES.filter((m) => m !== world);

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
  const companionShown = useCompanionShown();
  return (
    <div className={s.shell}>
      <nav className={`${s.sidebar} ${platform.kind === 'desktop' ? s.crowded : ''}`} aria-label="Main">
        <div className={s.brand}>
          <span className={s.brandMark} aria-hidden>✦</span>
          <span className={s.brandText}>{name ? `${name}’s ORCA` : 'ORCA ✦ you'}</span>
        </div>
        {places.map((m) => (
          <NavLink key={m.id} to={m.path} end={m.path === '/'} title={m.label} className={({ isActive }) => `${s.link} ${isActive ? s.active : ''}`}>
            <span className={s.icon} aria-hidden>{m.icon}</span>
            <span className={s.label}>{m.label}</span>
            {m.id === 'inbox' && unread > 0 && <span className={s.badge} aria-label={`${unread} unread`}>{unread}</span>}
          </NavLink>
        ))}
        {platform.kind === 'desktop' &&
          DESKTOP_PAGES.map((p) => (
            <NavLink key={p.path} to={p.path} title={p.label} className={({ isActive }) => `${s.link} ${isActive ? s.active : ''}`}>
              <span className={s.icon} aria-hidden>{p.icon}</span>
              <span className={s.label}>{p.label}</span>
            </NavLink>
          ))}
        <NavLink to={world.path} title={`${twinName}’s world`} className={({ isActive }) => `${s.link} ${isActive ? s.active : ''} ${s.museLink}`}>
          <span className={s.icon} aria-hidden>{world.icon}</span>
          <span className={s.linkText}>
            {twinName}
            <span className={s.suffix}>’s world</span>
          </span>
        </NavLink>
      </nav>
      <main className={s.main}>
        {platform.kind === 'desktop' && <FocusLine link={platform.desktop.focus} tone="page" className={focusStyles.shellLine} />}
        <Outlet />
      </main>
      {!companionShown && <FloatingMuse twinName={twinName} />}
      <MuseCanvasHost />
    </div>
  );
}
