import { describe, expect, it } from 'vitest';
import { FrameSlicer } from './frames';

const ramp = (from: number, length: number) => Float32Array.from({ length }, (_, i) => from + i);

describe('collecting the audio thread’s blocks into frames', () => {
  it('gives a frame once 512 samples are in, from blocks of 128, and keeps the order of the samples', () => {
    const slicer = new FrameSlicer(512);
    const frames: Float32Array[] = [];
    for (let block = 0; block < 12; block++) frames.push(...slicer.push(ramp(block * 128, 128)));
    expect(frames).toHaveLength(3);
    expect(frames.map((f) => f.length)).toEqual([512, 512, 512]);
    expect([...frames.flatMap((f) => [...f])]).toEqual([...ramp(0, 1536)]);
  });

  it('carries what is left over into the next frame, whatever size the blocks come in', () => {
    const slicer = new FrameSlicer(8);
    const out: number[][] = [];
    for (const size of [3, 7, 1, 20, 5]) for (const f of slicer.push(new Float32Array(size))) out.push([...f]);
    expect(out).toHaveLength(4);
    expect(slicer.push(ramp(0, 4))).toHaveLength(1);
  });

  it('hands out frames that later blocks cannot change', () => {
    const slicer = new FrameSlicer(4);
    const [first] = slicer.push(ramp(1, 4));
    slicer.push(ramp(100, 4));
    expect([...first!]).toEqual([1, 2, 3, 4]);
  });

  it('gives nothing for an empty block', () => {
    expect(new FrameSlicer(4).push(new Float32Array(0))).toEqual([]);
  });
});
