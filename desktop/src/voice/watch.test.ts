// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { CARRY_FRAMES, createInterruptWatch, INTERRUPT_GRACE_FRAMES, INTERRUPT_MIN_FRAMES } from './watch';

const frame = (n: number) => new Float32Array([n]);

describe('the interruption watch', () => {
  it('drops the frames of the grace without asking the detector, so her first syllable cannot trip it', () => {
    const watch = createInterruptWatch();
    let asked = 0;
    for (let i = 0; i < INTERRUPT_GRACE_FRAMES; i++) expect(watch.push(frame(i), () => (asked++, true))).toBe(false);
    expect(asked).toBe(0);
    expect(watch.lastFrames()).toEqual([]);
  });

  it('fires on the frame that makes speech last long enough, and not before', () => {
    const watch = createInterruptWatch();
    for (let i = 0; i < INTERRUPT_GRACE_FRAMES; i++) watch.push(frame(0), () => true);
    const results = Array.from({ length: INTERRUPT_MIN_FRAMES }, () => watch.push(frame(1), () => true));
    expect(results.slice(0, -1).every((r) => !r)).toBe(true);
    expect(results.at(-1)).toBe(true);
  });

  it('starts counting again when speech stops, so a cough and then a pause is not an interruption', () => {
    const watch = createInterruptWatch();
    for (let i = 0; i < INTERRUPT_GRACE_FRAMES; i++) watch.push(frame(0), () => true);
    for (let i = 0; i < INTERRUPT_MIN_FRAMES - 1; i++) watch.push(frame(1), () => true);
    expect(watch.push(frame(0), () => false)).toBe(false);
    for (let i = 0; i < INTERRUPT_MIN_FRAMES - 1; i++) expect(watch.push(frame(1), () => true)).toBe(false);
    expect(watch.push(frame(1), () => true)).toBe(true);
  });

  it('keeps only the last few frames, which are what the new utterance starts with', () => {
    const watch = createInterruptWatch();
    for (let i = 0; i < INTERRUPT_GRACE_FRAMES; i++) watch.push(frame(-1), () => false);
    for (let i = 0; i < CARRY_FRAMES + 10; i++) watch.push(frame(i), () => false);
    const kept = watch.lastFrames();
    expect(kept).toHaveLength(CARRY_FRAMES);
    expect(kept[0]).toEqual(frame(10));
    expect(kept.at(-1)).toEqual(frame(CARRY_FRAMES + 9));
  });

  it('forgets everything on clear, and frames already handed out are not emptied by it', () => {
    const watch = createInterruptWatch();
    for (let i = 0; i < INTERRUPT_GRACE_FRAMES + 3; i++) watch.push(frame(i), () => false);
    const taken = watch.lastFrames();
    expect(taken).toHaveLength(3);
    watch.clear();
    expect(taken).toHaveLength(3);
    expect(watch.lastFrames()).toEqual([]);
    expect(watch.push(frame(0), () => true)).toBe(false);
    let asked = 0;
    for (let i = 1; i < INTERRUPT_GRACE_FRAMES; i++) watch.push(frame(0), () => (asked++, true));
    expect(asked).toBe(0);
  });
});
