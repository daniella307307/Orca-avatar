export const CAPTURE_PROCESSOR = 'orca-capture';

/** Collects the audio thread's small blocks (128 samples) into the frames the voice-activity model takes, keeping what is left over for the next block. */
export class FrameSlicer {
  private frame: Float32Array;
  private filled = 0;

  constructor(private readonly size: number) {
    this.frame = new Float32Array(size);
  }

  /** The frames the new samples complete. Each is a new array, free to be handed to another thread. */
  push(samples: Float32Array): Float32Array[] {
    const done: Float32Array[] = [];
    let at = 0;
    while (at < samples.length) {
      const take = Math.min(this.size - this.filled, samples.length - at);
      this.frame.set(samples.subarray(at, at + take), this.filled);
      this.filled += take;
      at += take;
      if (this.filled === this.size) {
        done.push(this.frame);
        this.frame = new Float32Array(this.size);
        this.filled = 0;
      }
    }
    return done;
  }
}

/** How loud a frame is, 0 to 1, for the meter. Speech in a quiet room is about a quarter of the scale. */
export function frameLevel(frame: Float32Array): number {
  let sum = 0;
  for (const x of frame) sum += x * x;
  return Math.min(1, Math.sqrt(sum / (frame.length || 1)) * 4);
}
