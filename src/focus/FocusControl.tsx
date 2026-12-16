import { useEffect, useId, useRef, useState } from 'react';
import type { FocusLink } from '../platform/contract';
import { useFocus, useNow } from './hooks';
import { FOCUS_CHOICES, focusChoiceLabel } from './model';
import { FocusTime } from './FocusTime';
import s from './Focus.module.css';

/**
 * Starts a session from the same four choices as the tray; while one runs, shows the time left or over, with End.
 * The choices are buttons behind Focus…, not a select: Chromium on Linux changes a closed select's value on an arrow
 * key, which would start a session while someone only looked through the choices.
 */
export function FocusControl({ link, openSettings, className }: { link: FocusLink; openSettings?: () => void; className?: string }) {
  const focus = useFocus();
  const now = useNow();
  const [open, setOpen] = useState(false);
  const choices = useId();
  const opener = useRef<HTMLButtonElement>(null);
  const ender = useRef<HTMLButtonElement>(null);
  const pressedHere = useRef(false);
  useEffect(() => {
    setOpen(false);
    if (!pressedHere.current) return;
    pressedHere.current = false;
    (focus.state === 'on' ? ender : opener).current?.focus();
  }, [focus.state]);

  const close = () => {
    setOpen(false);
    opener.current?.focus();
  };

  return (
    <div
      className={`${s.chip} ${className ?? ''}`}
      data-testid="focus-chip"
      onKeyDown={(event) => {
        if (!open || event.key !== 'Escape') return;
        event.preventDefault();
        close();
      }}
    >
      {focus.state === 'on' ? (
        <>
          <FocusTime focus={focus} now={now} className={s.running} />
          <button
            ref={ender}
            type="button"
            className={s.chipButton}
            onClick={() => {
              pressedHere.current = true;
              void link.end();
            }}
          >
            End focus
          </button>
        </>
      ) : (
        <>
          <button ref={opener} type="button" className={s.chipButton} aria-expanded={open} aria-controls={open ? choices : undefined} onClick={() => setOpen(!open)}>
            Focus…
          </button>
          {open && (
            <div id={choices} className={s.choices} role="group" aria-label="Start focus">
              {FOCUS_CHOICES.map((minutes) => (
                <button
                  key={String(minutes)}
                  type="button"
                  className={s.chipButton}
                  onClick={() => {
                    pressedHere.current = true;
                    close();
                    void link.start(minutes);
                  }}
                >
                  {focusChoiceLabel(minutes)}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {openSettings && (
        <button type="button" className={s.chipButton} onClick={openSettings} aria-label="Focus and check-in settings" title="Focus and check-in settings">
          ⚙
        </button>
      )}
    </div>
  );
}
