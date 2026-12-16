import type { FocusLine } from '../../../src/focus/model';
import type { Focus } from './focus';
import { nextAction, timing } from './policy';

/** The coarse re-check that catches what a timer cannot: wall-clock jumps and suspend without a resume event. */
export const CHECK_EVERY_MS = 60_000;
/** setTimeout fires at once for any delay above 2^31 - 1 ms (about 24.8 days). */
const MAX_TIMER_MS = 2 ** 31 - 1;

export interface FocusSchedulerDeps {
  readonly focus: Focus;
  /** Her line, once: in every window, and as a desktop notification when her companion is not shown. */
  readonly fire: (line: FocusLine) => void;
  readonly clock?: () => number;
  /** Runs on every periodic check, so a label that counts minutes stays current. */
  readonly tick?: () => void;
}

export interface FocusScheduler {
  /** Speaks what is due, then re-arms. The timer, the periodic check, resume and unlock all call this. */
  check(): void;
  /** Points the timer at the next time she may speak. Called after anything the policy reads changes. */
  arm(): void;
  start(): void;
  stop(): void;
}

/**
 * Like the reminder scheduler: one timer aimed at the policy's next time, a coarse periodic check, and a re-check
 * on wake. Speaking is recorded before it is shown, and records the time she spoke, so a clock that jumps past a
 * planned end and a check-in time fires one line now, and the next one a full gap later.
 */
export function createFocusScheduler({ focus, fire, clock = Date.now, tick = () => undefined }: FocusSchedulerDeps): FocusScheduler {
  const t = timing(focus.minuteMs);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let periodic: ReturnType<typeof setInterval> | undefined;

  const upNext = (now: number) => nextAction(focus.state(), focus.settings(), focus.spoken(now), now, t);

  function arm(): void {
    clearTimeout(timer);
    const action = upNext(clock());
    timer = action === null ? undefined : setTimeout(check, Math.min(Math.max(action.at - clock(), 0), MAX_TIMER_MS));
  }

  function check(): void {
    const now = clock();
    const action = upNext(now);
    if (action !== null && action.at <= now) {
      try {
        fire(focus.speak(action.kind, now));
      } catch (error) {
        console.error('[orca] a focus line could not be shown', error);
      }
    }
    tick();
    arm();
  }

  return {
    check,
    arm,
    start() {
      check();
      clearInterval(periodic);
      periodic = setInterval(check, CHECK_EVERY_MS);
    },
    stop() {
      clearTimeout(timer);
      clearInterval(periodic);
    },
  };
}
