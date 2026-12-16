import { useState } from 'react';
import type { FocusLink } from '../platform/contract';
import { useFocusLine } from './hooks';
import { LINE_ACTION_LABELS, lineActions } from './model';
import s from './Focus.module.css';

/**
 * Her line about a session you started: the planned end, or a check-in. It waits for an answer in every window,
 * with no timer of its own, and goes away when it is answered anywhere, or the session ends.
 */
export function FocusLine({ link, tone, className }: { link: FocusLink; tone: 'glass' | 'page'; className?: string }) {
  const waiting = useFocusLine();
  const [answered, setAnswered] = useState<number | null>(null);
  const line = waiting !== null && answered !== waiting.id ? waiting : null;
  // With no line the section stays, hidden, so its live region is in the page before the words arrive: a screen reader skips words that arrive with their region.
  return (
    <section
      className={line ? `${s.line} ${tone === 'glass' ? s.glass : s.page} ${className ?? ''}` : 'visually-hidden'}
      aria-label={line ? (line.kind === 'end' ? 'Focus time is up' : 'Check-in') : undefined}
      data-testid={line ? 'focus-line' : undefined}
    >
      <p className={s.lineText} role="status">
        {line?.text}
      </p>
      {line && (
        <div className={s.answers}>
          {lineActions(line.kind).map((action) => (
            <button
              key={action}
              type="button"
              className={s.answer}
              onClick={() => {
                setAnswered(line.id);
                void link.respond(line.id, action);
              }}
            >
              {LINE_ACTION_LABELS[action]}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
