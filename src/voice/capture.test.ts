import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

class FakeTarget {
  readonly listeners = new Map<string, Set<() => void>>();
  addEventListener(type: string, listener: () => void) {
    this.listeners.set(type, (this.listeners.get(type) ?? new Set()).add(listener));
  }
  removeEventListener(type: string, listener: () => void) {
    this.listeners.get(type)?.delete(listener);
  }
  fire(type: string) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener();
  }
}
class FakeTrack extends FakeTarget {
  readonly stop = vi.fn();
}
class FakeStream extends FakeTarget {
  constructor(readonly tracks: readonly FakeTrack[]) {
    super();
  }
  getTracks() {
    return this.tracks;
  }
}

function rig({ deny = false, workletFails = false } = {}) {
  const tracks = [new FakeTrack(), new FakeTrack()];
  const stream = new FakeStream(tracks);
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
    return stream as unknown as MediaStream;
  });
  const createContext = vi.fn((_options: AudioContextOptions) => context as unknown as AudioContext);
  const pushed: Float32Array[] = [];
  const ended = vi.fn();
  const start = () => startCapture({ workletUrl: 'app://orca/assets/capture.js', push: (f) => void pushed.push(f), ended, media: { getUserMedia } as unknown as MediaDevices, createContext });
  return { tracks, stream, context, getUserMedia, createContext, connected, pushed, ended, start };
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

  it('says once when the device goes away mid-stream, whether its track ends or the stream goes inactive', async () => {
    vi.stubGlobal('AudioWorkletNode', FakeNode);
    const r = rig();
    await r.start();
    r.tracks[0]!.fire('ended');
    r.stream.fire('inactive');
    r.tracks[1]!.fire('ended');
    expect(r.ended).toHaveBeenCalledTimes(1);
    const s = rig();
    await s.start();
    s.stream.fire('inactive');
    expect(s.ended).toHaveBeenCalledTimes(1);
  });

  it('says nothing about an end it caused by stopping, and listens for none after', async () => {
    vi.stubGlobal('AudioWorkletNode', FakeNode);
    const r = rig();
    const capture = await r.start();
    capture.stop();
    r.tracks[0]!.fire('ended');
    r.stream.fire('inactive');
    expect(r.ended).not.toHaveBeenCalled();
    expect([...r.stream.listeners.values(), ...r.tracks.flatMap((t) => [...t.listeners.values()])].every((set) => set.size === 0)).toBe(true);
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

describe('choosing the input device', () => {
  beforeEach(() => void vi.stubGlobal('AudioWorkletNode', FakeNode));
  const context = () => ({
    state: 'running',
    audioWorklet: { addModule: vi.fn(async () => undefined) },
    createMediaStreamSource: () => ({ connect: () => undefined }),
    close: vi.fn(async () => undefined),
  });
  const media = (options: { missing?: boolean; inputs?: MediaDeviceInfo[] } = {}) => {
    const listeners: Record<string, () => void> = {};
    const tracks = [new FakeTrack()];
    const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) => {
      const wanted = (constraints.audio as MediaTrackConstraints).deviceId;
      if (wanted && options.missing) throw new DOMException('gone', 'OverconstrainedError');
      return new FakeStream(tracks) as unknown as MediaStream;
    });
    const inputs = options.inputs ?? [
      { kind: 'audioinput', deviceId: 'default', label: 'Default - Fake' },
      { kind: 'audioinput', deviceId: 'a', label: 'Fake Audio Input 1' },
      { kind: 'audioinput', deviceId: 'b', label: '' },
      { kind: 'videoinput', deviceId: 'cam', label: 'Camera' },
      { kind: 'audiooutput', deviceId: 'spk', label: 'Desk speakers' },
    ];
    const enumerateDevices = vi.fn(async () => inputs as MediaDeviceInfo[]);
    return {
      api: { getUserMedia, enumerateDevices, addEventListener: (name: string, l: () => void) => void (listeners[name] = l), removeEventListener: (name: string) => void delete listeners[name] },
      getUserMedia,
      listeners,
      tracks,
    };
  };
  const start = (m: ReturnType<typeof media>, extra: Record<string, unknown> = {}) =>
    startCapture({ workletUrl: 'app://orca/assets/capture.js', push: () => undefined, media: m.api as unknown as MediaDevices, createContext: () => context() as unknown as AudioContext, ...extra });

  it('asks for the system default when no device is chosen, and for exactly the chosen one otherwise, keeping the processing', async () => {
    const plain = media();
    await start(plain);
    expect((plain.getUserMedia.mock.calls[0]![0].audio as MediaTrackConstraints).deviceId).toBeUndefined();
    const chosen = media();
    await start(chosen, { device: 'a' });
    expect(chosen.getUserMedia).toHaveBeenCalledTimes(1);
    expect(chosen.getUserMedia.mock.calls[0]![0].audio).toMatchObject({ deviceId: { exact: 'a' }, echoCancellation: true, noiseSuppression: true, autoGainControl: true });
  });

  it('falls back to the default when the chosen device is not there, and keeps going', async () => {
    const m = media({ missing: true });
    const fellBack = await start(m, { device: 'gone' });
    expect(m.getUserMedia).toHaveBeenCalledTimes(2);
    expect((m.getUserMedia.mock.calls[1]![0].audio as MediaTrackConstraints).deviceId).toBeUndefined();
    expect(fellBack.onDefault).toBe(true);
    expect((await start(media(), { device: 'a' })).onDefault).toBe(false);
    expect((await start(media())).onDefault).toBe(true);
  });

  it('does not fall back for a refusal, which is the person’s answer and not a missing device', async () => {
    const m = media();
    m.getUserMedia.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'));
    await expect(start(m, { device: 'a' })).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(m.getUserMedia).toHaveBeenCalledTimes(1);
  });

  it('reports the audio inputs it sees once open, as ids and labels only, leaving out the system aliases, cameras and speakers', async () => {
    const m = media();
    const seen: unknown[] = [];
    await start(m, { devices: (list: unknown) => void seen.push(list) });
    await Promise.resolve();
    await Promise.resolve();
    expect(seen).toEqual([
      [
        { id: 'a', label: 'Fake Audio Input 1' },
        { id: 'b', label: 'Microphone' },
      ],
    ]);
  });

  it('reports again when a device is plugged in or removed, and stops listening for that when closed', async () => {
    const m = media();
    const seen: unknown[] = [];
    const capture = await start(m, { devices: (list: unknown) => void seen.push(list) });
    await Promise.resolve();
    await Promise.resolve();
    m.listeners['devicechange']!();
    await Promise.resolve();
    await Promise.resolve();
    expect(seen).toHaveLength(2);
    capture.stop();
    expect(m.listeners['devicechange']).toBeUndefined();
    expect(m.tracks[0]!.stop).toHaveBeenCalled();
  });

  it('asks for no list when nobody wants one', async () => {
    const m = media();
    await start(m);
    expect(m.api.enumerateDevices).not.toHaveBeenCalled();
  });
});
