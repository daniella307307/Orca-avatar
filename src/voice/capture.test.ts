import { afterEach, describe, expect, it, vi } from 'vitest';
import { startCapture } from './capture';

class FakeNode {
  static made: FakeNode[] = [];
  port: { onmessage: ((event: { data: Float32Array }) => void) | null } = { onmessage: null };
  constructor(
    readonly context: unknown,
    readonly name: string,
    readonly options: unknown,
  ) {
    FakeNode.made.push(this);
  }
}

function rig({ deny = false, workletFails = false } = {}) {
  const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
  const connected: unknown[] = [];
  const context = {
    state: 'running',
    audioWorklet: { addModule: vi.fn(async (_url: string) => undefined) },
    createMediaStreamSource: () => ({ connect: (node: unknown) => void connected.push(node) }),
    close: vi.fn(async () => void (context.state = 'closed')),
  };
  if (workletFails) context.audioWorklet.addModule = vi.fn(async () => Promise.reject(new Error('no module')));
  const getUserMedia = vi.fn(async (_constraints: MediaStreamConstraints) => {
    if (deny) throw new DOMException('Permission denied', 'NotAllowedError');
    return { getTracks: () => tracks } as unknown as MediaStream;
  });
  const createContext = vi.fn((_options: AudioContextOptions) => context as unknown as AudioContext);
  const pushed: Float32Array[] = [];
  const start = () => startCapture({ workletUrl: 'app://orca/assets/capture.js', push: (f) => void pushed.push(f), media: { getUserMedia } as unknown as MediaDevices, createContext });
  return { tracks, context, getUserMedia, createContext, connected, pushed, start };
}

afterEach(() => {
  FakeNode.made = [];
  vi.unstubAllGlobals();
});
vi.stubGlobal('AudioWorkletNode', FakeNode);

describe('opening the microphone', () => {
  it('asks for one processed channel, at 16 kHz, loads the worklet from the page’s own origin and passes the frames on', async () => {
    vi.stubGlobal('AudioWorkletNode', FakeNode);
    const r = rig();
    await r.start();
    expect(r.getUserMedia).toHaveBeenCalledWith({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    expect(r.createContext).toHaveBeenCalledWith({ sampleRate: 16_000 });
    expect(r.context.audioWorklet.addModule).toHaveBeenCalledWith('app://orca/assets/capture.js');
    const node = FakeNode.made[0]!;
    expect(node.name).toBe('orca-capture');
    expect(r.connected).toEqual([node]);
    const frame = new Float32Array(512);
    node.port.onmessage?.({ data: frame });
    expect(r.pushed).toEqual([frame]);
  });

  it('stops every track and closes the context when stopped, so nothing stays open', async () => {
    vi.stubGlobal('AudioWorkletNode', FakeNode);
    const r = rig();
    const capture = await r.start();
    expect(r.tracks.every((t) => t.stop.mock.calls.length === 0)).toBe(true);
    capture.stop();
    expect(r.tracks.map((t) => t.stop.mock.calls.length)).toEqual([1, 1]);
    expect(r.context.close).toHaveBeenCalledTimes(1);
    capture.stop();
    expect(r.context.close).toHaveBeenCalledTimes(1);
  });

  it('rejects with the browser’s error when the microphone is refused, having opened nothing', async () => {
    const r = rig({ deny: true });
    await expect(r.start()).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(r.createContext).not.toHaveBeenCalled();
  });

  it('closes the microphone it had just opened when the worklet cannot be loaded', async () => {
    vi.stubGlobal('AudioWorkletNode', FakeNode);
    const r = rig({ workletFails: true });
    await expect(r.start()).rejects.toThrow('no module');
    expect(r.tracks.map((t) => t.stop.mock.calls.length)).toEqual([1, 1]);
    expect(r.context.close).toHaveBeenCalledTimes(1);
  });
});
