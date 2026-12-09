export const AVATAR_STATES = [
  'idle',
  'greeting',
  'exploring',
  'working',
  'reading',
  'interacting',
  'celebrating',
  'notification',
  'thinking',
] as const;

export type AvatarState = (typeof AVATAR_STATES)[number];

/** Short performances that play once and then hand back control. */
export type OneShotState = Extract<AvatarState, 'greeting' | 'exploring' | 'interacting' | 'celebrating' | 'notification'>;

/** States that last as long as the underlying activity does. */
export type SustainedState = Extract<AvatarState, 'working' | 'reading' | 'thinking'>;

/** Higher wins. A one-shot interrupts only a strictly lower one-shot. */
export const PRIORITY: Readonly<Record<AvatarState, number>> = {
  idle: 0,
  working: 1,
  reading: 1,
  thinking: 2,
  exploring: 2,
  greeting: 3,
  interacting: 3,
  notification: 4,
  celebrating: 5,
};

/** How long each one-shot performance runs before falling back. */
export const ONE_SHOT_MS: Readonly<Record<OneShotState, number>> = {
  greeting: 2600,
  exploring: 1600,
  interacting: 2000,
  notification: 3200,
  celebrating: 3400,
};

/** Safety net so a lost `*.ended` event can never pin the avatar in a state. */
export const SUSTAIN_TIMEOUT_MS: Readonly<Record<SustainedState, number>> = {
  working: 15 * 60_000,
  reading: 15 * 60_000,
  thinking: 60_000,
};

export const STATE_LABELS: Readonly<Record<AvatarState, string>> = {
  idle: 'Relaxing',
  greeting: 'Saying hello',
  exploring: 'Exploring',
  working: 'Working',
  reading: 'Reading',
  interacting: 'Playing',
  celebrating: 'Celebrating',
  notification: 'Heads up',
  thinking: 'Waiting on ORCA',
};
