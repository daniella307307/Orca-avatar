import { NavLink } from 'react-router-dom';
import { Button } from '../design/ui';
import type { ContextLink } from '../platform/contract';
import { usePrivacy } from './hooks';
import { describePause, isPaused, PAUSE_FIELDS, type PauseScope } from './privacy';
import s from './Privacy.module.css';

export function ContextTabs() {
  return (
    <nav className={s.tabs} aria-label="Privacy and memory">
      <NavLink to="/privacy" className={s.tab}>
        Privacy
      </NavLink>
      <NavLink to="/memory" className={s.tab}>
        Memory
      </NavLink>
    </nav>
  );
}

export function Switch({ label, checked, disabled, describedBy, onChange }: { label: string; checked: boolean; disabled?: boolean; describedBy?: string; onChange: (on: boolean) => void }) {
  return (
    <label className={s.switch}>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} aria-checked={checked} aria-describedby={describedBy} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

export function PauseControls({ scope, link, name }: { scope: PauseScope; link: ContextLink; name: string }) {
  const pause = usePrivacy()[PAUSE_FIELDS[scope]];
  const now = Date.now();
  if (pause !== null && isPaused(pause, now)) {
    return (
      <div className={s.actions}>
        <p className={s.status} role="status">
          {name} paused {describePause(pause, now)}.
        </p>
        <Button onClick={() => void link.resume(scope)}>Resume</Button>
      </div>
    );
  }
  return (
    <div className={s.actions} role="group" aria-label={`Pause ${name.toLowerCase()}`}>
      <Button onClick={() => void link.pause(scope, 'hour')}>Pause for 1 hour</Button>
      <Button onClick={() => void link.pause(scope, 'tomorrow')}>Pause until tomorrow morning</Button>
      <Button onClick={() => void link.pause(scope, 'until-resumed')}>Pause until I resume</Button>
    </div>
  );
}
