import { MODE_LABELS, MODES, isMode } from './model';
import type { ContextLink } from '../platform/contract';
import { useMode, usePrivacy } from './hooks';

export function ModeControl({ link, className, selectClassName }: { link: ContextLink; className?: string; selectClassName?: string }) {
  const { mode } = useMode();
  const { modes } = usePrivacy();
  if (!modes) return null;
  return (
    <label className={className}>
      Mode
      <select
        className={selectClassName}
        value={mode ?? 'none'}
        onChange={(event) => void link.setMode(isMode(event.target.value) ? event.target.value : null)}
      >
        <option value="none">None</option>
        {MODES.map((m) => (
          <option key={m} value={m}>
            {MODE_LABELS[m]}
          </option>
        ))}
      </select>
    </label>
  );
}
