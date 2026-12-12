import { VOICE_FRAME } from '../platform/contract';
import { CAPTURE_PROCESSOR, FrameSlicer } from './frames';

// The audio worklet's global scope is not in the DOM typings, so the two names used are declared here.
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor & { process(inputs: Float32Array[][]): boolean }): void;

class CaptureProcessor extends AudioWorkletProcessor {
  private readonly slicer = new FrameSlicer(VOICE_FRAME);

  process(inputs: Float32Array[][]): boolean {
    const channel = inputs[0]?.[0];
    if (channel) for (const frame of this.slicer.push(channel)) this.port.postMessage(frame, [frame.buffer]);
    return true;
  }
}

registerProcessor(CAPTURE_PROCESSOR, CaptureProcessor);
