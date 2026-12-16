/** Frames of 512 samples at 16 kHz, so 32 ms each. All three numbers are guesses, unmeasured in a room (ADR 0011). */
export const INTERRUPT_GRACE_FRAMES = 20;
export const INTERRUPT_MIN_FRAMES = 13;
export const CARRY_FRAMES = 24;

export interface InterruptWatch {
  /**
   * Takes one frame of what she can hear while she talks. `hears` feeds the frame to a speech detector and says whether
   * speech is going on now; it is not called during the grace, so the echo canceller can settle on her first syllable.
   * True the frame the speech has lasted long enough.
   */
  push(frame: Float32Array, hears: (frame: Float32Array) => boolean): boolean;
  lastFrames(): readonly Float32Array[];
  clear(): void;
}

export function createInterruptWatch(): InterruptWatch {
  let seen = 0;
  let run = 0;
  let ring: Float32Array[] = [];
  return {
    push(frame, hears) {
      if (seen++ < INTERRUPT_GRACE_FRAMES) return false;
      ring.push(frame);
      if (ring.length > CARRY_FRAMES) ring.shift();
      run = hears(frame) ? run + 1 : 0;
      return run >= INTERRUPT_MIN_FRAMES;
    },
    lastFrames: () => ring,
    clear() {
      seen = 0;
      run = 0;
      ring = [];
    },
  };
}
