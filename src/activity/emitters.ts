import type { ActivityBus } from './bus';

const EDITABLE = 'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]), textarea, select, [contenteditable=""], [contenteditable="true"]';

/** Talking with her is not activity, so a field marked with this attribute (her chat input) is not read as editing. */
const NOT_ACTIVITY = 'data-not-activity';

function isEditable(target: EventTarget | null): boolean {
  return target instanceof Element && target.matches(EDITABLE) && !target.closest(`[${NOT_ACTIVITY}]`);
}

export interface DomEmitterOptions {
  /** Milliseconds without pointer or keyboard input before `user.idle`. */
  idleAfterMs?: number;
  /** A return after this long away counts as a new greeting-worthy visit. */
  resumeAfterMs?: number;
}

/**
 * Wires real browser signals to the bus: form focus, inactivity and tab
 * visibility. Returns a cleanup function. Safe to call once at app start.
 */
export function installDomEmitters(bus: ActivityBus, options: DomEmitterOptions = {}): () => void {
  const idleAfterMs = options.idleAfterMs ?? 60_000;
  const resumeAfterMs = options.resumeAfterMs ?? 30 * 60_000;
  let idle = false;
  let idleSince = 0;
  let lastInput = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const goIdle = (lastActiveAt: number) => {
    if (idle) return;
    idle = true;
    idleSince = Date.now();
    bus.emit({ type: 'user.idle', lastActiveAt });
  };

  const wake = () => {
    if (idle) {
      idle = false;
      bus.emit({ type: Date.now() - idleSince >= resumeAfterMs ? 'session.resumed' : 'user.active' });
    }
    lastInput = Date.now();
    clearTimeout(timer);
    timer = setTimeout(() => goIdle(lastInput), idleAfterMs);
  };

  const onFocusIn = (e: FocusEvent) => {
    if (isEditable(e.target)) bus.emit({ type: 'editing.started' });
  };
  const onFocusOut = (e: FocusEvent) => {
    if (isEditable(e.target) && !isEditable(e.relatedTarget)) bus.emit({ type: 'editing.ended' });
  };
  const onVisibility = () => (document.hidden ? goIdle(Date.now()) : wake());

  const activity = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
  activity.forEach((type) => window.addEventListener(type, wake, { passive: true }));
  document.addEventListener('focusin', onFocusIn);
  document.addEventListener('focusout', onFocusOut);
  document.addEventListener('visibilitychange', onVisibility);
  timer = setTimeout(() => goIdle(lastInput), idleAfterMs);

  return () => {
    clearTimeout(timer);
    activity.forEach((type) => window.removeEventListener(type, wake));
    document.removeEventListener('focusin', onFocusIn);
    document.removeEventListener('focusout', onFocusOut);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

let requestSeq = 0;

/**
 * Wrap any real async operation. If it is still pending after `thresholdMs`
 * the avatar shows `thinking` until it settles. Fast operations emit nothing.
 */
export function trackRequest<T>(bus: ActivityBus, work: Promise<T>, thresholdMs = 600): Promise<T> {
  const requestId = `r${++requestSeq}`;
  let started = false;
  const timer = setTimeout(() => {
    started = true;
    bus.emit({ type: 'request.started', requestId });
  }, thresholdMs);
  const settle = () => {
    clearTimeout(timer);
    if (started) bus.emit({ type: 'request.settled', requestId });
  };
  work.then(settle, settle);
  return work;
}
