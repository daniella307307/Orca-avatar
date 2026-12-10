import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { activityBus } from '../../activity/bus';
import type { NotificationCategory } from '../../activity/events';
import { useOverlays } from '../../design/overlays';
import { useMusePreferences } from '../customization/preferences';
import { useAvatarEngine } from '../engine/controller';
import { STATE_LABELS } from '../engine/states';
import { MuseSurface } from '../MuseSurface';
import { speechFor } from '../speech';
import s from './FloatingMuse.module.css';

/** Last notification category, so her bubble can say "reminder" without knowing its content. */
function useLastNotificationCategory() {
  const [category, setCategory] = useState<NotificationCategory>();
  useEffect(
    () =>
      activityBus.subscribe(({ event }) => {
        if (event.type === 'notification.received') setCategory(event.category);
      }),
    [],
  );
  return category;
}

export interface FloatingMuseProps {
  /** Route of the dedicated world; the companion hides there because Muse is already on screen. */
  worldPath?: string;
  /** What the user calls their twin. */
  twinName?: string;
}

/**
 * The companion that follows you through ORCA. Steps aside while any dialog or
 * drawer is open, never sits above modals, and can be collapsed, moved or hidden.
 */
export function FloatingMuse({ worldPath = '/muse', twinName = 'Muse' }: FloatingMuseProps) {
  const { floating, dock, setFloating, setDock } = useMusePreferences();
  const state = useAvatarEngine((e) => e.state);
  const overlayOpen = useOverlays((o) => o.open > 0);
  const { pathname } = useLocation();
  const category = useLastNotificationCategory();
  if (pathname.startsWith(worldPath)) return null;

  const speech = speechFor(state, category);
  const label = STATE_LABELS[state];
  const dot = <span className={s.dot} data-state={state} aria-hidden />;

  return (
    <aside className={`${s.dock} ${s[dock]} ${overlayOpen ? s.away : ''}`} aria-label={`${twinName}, your digital twin`} inert={overlayOpen || undefined}>
      {speech && floating !== 'hidden' && (
        <div className={s.bubble} role="status" aria-live="polite">
          {speech}
        </div>
      )}
      {floating === 'hidden' && (
        <button className={s.restore} onClick={() => setFloating('compact')}>✦ Show {twinName}</button>
      )}
      {floating === 'compact' && (
        <button className={s.compact} onClick={() => setFloating('expanded')} aria-label={`Open ${twinName}. She is ${label.toLowerCase()}.`} title={label}>
          {!overlayOpen && <MuseSurface framing="portrait" interactive={false} mask="circle" />}
          {dot}
        </button>
      )}
      {floating === 'expanded' && (
        <div className={s.card} role="group" aria-label={twinName}>
          <div className={s.cardHead}>
            <div>
              <div className={s.name}>{twinName}</div>
              <span className={s.status}>{dot}{label}</span>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              <button className={s.iconBtn} onClick={() => setDock(dock === 'right' ? 'left' : 'right')} aria-label={`Move to the ${dock === 'right' ? 'left' : 'right'}`} title="Move">⇆</button>
              <button className={s.iconBtn} onClick={() => setFloating('compact')} aria-label="Minimize" title="Minimize">–</button>
              <button className={s.iconBtn} onClick={() => setFloating('hidden')} aria-label={`Hide ${twinName}`} title="Hide">✕</button>
            </div>
          </div>
          <div className={s.stage}>
            {!overlayOpen && <MuseSurface framing="full" />}
          </div>
          <div className={s.cardFoot}>
            <Link className={s.worldLink} to={worldPath}>Enter her world ✦</Link>
            <button className={s.iconBtn} onClick={() => activityBus.emit({ type: 'avatar.interacted', target: 'avatar' })} aria-label={`Say hi to ${twinName}`} title="Say hi">♡</button>
          </div>
        </div>
      )}
    </aside>
  );
}
