import { focusLabel, isOver, type FocusOn } from './model';

/** "Focus: 18 min left". A screen reader hears only that the time is up, not every minute of the countdown. */
export function FocusTime({ focus, now, className }: { focus: FocusOn; now: number; className?: string }) {
  return (
    <>
      <span className={className}>Focus: {focusLabel(focus, now)}</span>
      <span className="visually-hidden" role="status">
        {isOver(focus, now) ? 'Focus time is up' : ''}
      </span>
    </>
  );
}
