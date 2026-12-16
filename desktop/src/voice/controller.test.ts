// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VOICE_FRAME, type ChatEvent, type ChatSendResult, type OrcaWindow, type VoiceModel, type VoiceSpeech, type VoiceStatus } from '../../../src/platform/contract';
import type { ResolvedModels } from './catalog';
import { createVoice, type ProcessEvents, type Voice, type VoiceDeps, type VoiceProcess } from './controller';
import { LISTEN_TIMEOUT_MS, NOTICE_MS } from './machine';
import type { FromWorker, ToWorker } from './protocol';
import type { DownloadOutcome, ModelStore } from './store';

const MODEL: VoiceModel = { id: 'm', role: 'stt', name: 'M', purpose: 'p', bytes: 10, licence: 'MIT', source: 'github.com', state: 'ready', received: 10, failure: null };

function fakeStore(present: boolean, outcome: DownloadOutcome = { kind: 'done' }) {
  let here = present;
  const listeners = new Set<() => void>();
  const store: ModelStore & { changed(): void; received: number } = {
    received: 0,
    open: async () => undefined,
    models: () => [{ ...MODEL, state: here ? 'ready' : 'absent', received: store.received }],
    resolved: () => (here ? ({} as ResolvedModels) : null),
    async download() {
      if (outcome.kind === 'done') here = true;
      listeners.forEach((l) => l());
      return outcome;
    },
    cancel: vi.fn(),
    onChange: (l) => (listeners.add(l), () => void listeners.delete(l)),
    changed: () => listeners.forEach((l) => l()),
  };
  return store;
}

class FakeProcess implements VoiceProcess {
  readonly sent: ToWorker[] = [];
  killed = 0;
  constructor(readonly events: ProcessEvents) {}
  send(message: ToWorker) {
    this.sent.push(message);
  }
  kill() {
    this.killed++;
    // A real process reports its exit after it is killed.
    this.events.exit();
  }
  say(message: FromWorker | unknown) {
    this.events.message(message);
  }
  get types() {
    return this.sent.map((m) => m.type);
  }
}

interface Rig {
  voice: Voice;
  processes: FakeProcess[];
  proc: () => FakeProcess;
  statuses: VoiceStatus[];
  speech: VoiceSpeech[];
  chatCalls: { text: string; spoken: boolean; from: string }[];
  chatStops: () => number;
  saved: { enabled: boolean; rate: number };
  setChat(send: (text: string) => ChatSendResult): void;
  logged: string[];
  store: ReturnType<typeof fakeStore>;
}

function rig({ present = true, enabled = false, rate = 1, outcome }: { present?: boolean; enabled?: boolean; rate?: number; outcome?: DownloadOutcome } = {}): Rig {
  const processes: FakeProcess[] = [];
  const statuses: VoiceStatus[] = [];
  const speech: VoiceSpeech[] = [];
  const chatCalls: { text: string; spoken: boolean; from: string }[] = [];
  const logged: string[] = [];
  let stops = 0;
  let send = (_text: string): ChatSendResult => ({ ok: true });
  const saved = { enabled, rate };
  const store = fakeStore(present, outcome);
  const deps: VoiceDeps = {
    store,
    spawn: (events) => {
      const p = new FakeProcess(events);
      processes.push(p);
      return p;
    },
    engine: { kind: 'scripted', transcripts: ['unused'] },
    chat: {
      send: (text, mode) => {
        chatCalls.push({ text, ...mode });
        return send(text);
      },
      stop: () => void stops++,
    },
    companion: { speech: (s) => void speech.push(s) },
    settings: {
      enabled: () => saved.enabled,
      setEnabled: (v) => void (saved.enabled = v),
      rate: () => saved.rate,
      setRate: (v) => void (saved.rate = v),
    },
    broadcast: (s) => void statuses.push(s),
    log: { error: (m: string) => void logged.push(m), info: (m: string) => void logged.push(m) },
  };
  const voice = createVoice(deps);
  return { voice, processes, proc: () => processes.at(-1)!, statuses, speech, chatCalls, chatStops: () => stops, saved, setChat: (f) => void (send = f), logged, store };
}

const frame = (level = 0.3) => Float32Array.from({ length: VOICE_FRAME }, (_, i) => level * Math.sin(i / 3));
const chat = (voice: Voice, ...events: ChatEvent[]) => events.forEach((e) => voice.chat(e));
const streaming = (text: string, seq = 1): ChatEvent => ({ type: 'streaming', text, seq });
const settled = (problem: Extract<ChatEvent, { type: 'settled' }>['problem'] = null, seq = 99): ChatEvent => ({ type: 'settled', view: null, problem, returned: null, seq });
const thinking: ChatEvent = { type: 'thinking', entry: { id: 'p', kind: 'user', text: 'x' }, newChat: false, seq: 0 };
const phase = (r: Rig) => r.voice.status().phase;

function listening(r: Rig, from: OrcaWindow = 'companion') {
  r.voice.setEnabled(true);
  r.proc().say({ type: 'ready', sherpa: null });
  r.voice.listen(from);
}
function said(r: Rig, text = 'What should I wear today?') {
  r.proc().say({ type: 'speech-start' });
  r.proc().say({ type: 'speech-end' });
  r.proc().say({ type: 'transcript', text });
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('turning voice on', () => {
  it('is off until asked, with no process and nothing saved', async () => {
    const r = rig();
    await r.voice.start();
    expect(r.voice.status()).toMatchObject({ enabled: false, phase: 'off', problem: null, rate: 1 });
    expect(r.voice.enabled()).toBe(false);
    expect(r.processes).toHaveLength(0);
  });

  it('starts the speech process when turned on, tells it what to build, and is ready when it says so', () => {
    const r = rig();
    r.voice.setEnabled(true);
    expect(r.voice.status()).toMatchObject({ enabled: true, phase: 'starting' });
    expect(r.proc().sent).toEqual([{ type: 'init', engine: { kind: 'scripted', transcripts: ['unused'] } }]);
    expect(r.saved.enabled).toBe(true);
    r.proc().say({ type: 'ready', sherpa: '2.0.3' });
    expect(r.voice.status().phase).toBe('ready');
    expect(r.logged.join()).toContain('sherpa-onnx 2.0.3');
    expect(r.statuses.map((s) => s.phase)).toEqual(['starting', 'ready']);
  });

  it('comes back on at start when it was left on', async () => {
    const r = rig({ enabled: true });
    await r.voice.start();
    expect(phase(r)).toBe('starting');
    expect(r.processes).toHaveLength(1);
  });

  it('waits for models when they are missing, starts when the download lands, and reports a failed one', async () => {
    const r = rig({ present: false });
    r.voice.setEnabled(true);
    expect(phase(r)).toBe('needs-models');
    expect(r.processes).toHaveLength(0);
    await r.voice.download();
    expect(phase(r)).toBe('starting');
    expect(r.processes).toHaveLength(1);

    const broken = rig({ present: false, outcome: { kind: 'failed', failure: 'checksum' } });
    await broken.voice.download();
    expect(broken.voice.status()).toMatchObject({ phase: 'off', problem: 'download' });
    broken.voice.setEnabled(true);
    expect(broken.voice.status()).toMatchObject({ phase: 'needs-models', problem: null });
  });

  it('turns off by ending the process, and an exit it caused is not a crash', () => {
    const r = rig();
    r.voice.setEnabled(true);
    r.proc().say({ type: 'ready', sherpa: null });
    r.voice.setEnabled(false);
    expect(r.proc().killed).toBe(1);
    expect(r.voice.status()).toMatchObject({ enabled: false, phase: 'off', problem: null });
    expect(r.saved.enabled).toBe(false);
    expect(r.processes).toHaveLength(1);
  });

  it('passes the store’s progress to every window as it comes, and sends nothing when nothing changed', () => {
    const r = rig({ present: false });
    r.store.changed();
    const first = r.statuses.length;
    r.store.changed();
    expect(r.statuses).toHaveLength(first);
    r.store.received = 5;
    r.store.changed();
    expect(r.statuses).toHaveLength(first + 1);
    expect(r.statuses.at(-1)!.models[0]).toMatchObject({ state: 'absent', received: 5 });
  });
});

describe('listening and hearing', () => {
  it('forwards microphone frames only while she listens, and only whole ones', () => {
    const r = rig();
    r.voice.setEnabled(true);
    r.proc().say({ type: 'ready', sherpa: null });
    r.voice.audio(frame());
    expect(r.proc().types).toEqual(['init']);

    r.voice.listen('companion');
    expect(r.proc().types).toEqual(['init', 'listen']);
    r.voice.audio(frame());
    r.voice.audio(new Float32Array(100));
    r.voice.audio([0.1, 0.2]);
    r.voice.audio(null);
    expect(r.proc().types).toEqual(['init', 'listen', 'audio']);
    r.proc().say({ type: 'speech-start' });
    expect(phase(r)).toBe('hearing');
    r.voice.audio(frame());
    expect(r.proc().types).toEqual(['init', 'listen', 'audio', 'audio']);

    r.proc().say({ type: 'speech-end' });
    r.voice.audio(frame());
    expect(r.proc().types).toEqual(['init', 'listen', 'audio', 'audio']);
  });

  it('times out after eight seconds of silence, and the note clears itself', () => {
    const r = rig();
    listening(r);
    vi.advanceTimersByTime(LISTEN_TIMEOUT_MS - 1);
    expect(phase(r)).toBe('listening');
    vi.advanceTimersByTime(1);
    expect(r.voice.status()).toMatchObject({ phase: 'ready', problem: 'not-heard' });
    expect(r.proc().types).toContain('abort');
    vi.advanceTimersByTime(NOTICE_MS);
    expect(r.voice.status()).toMatchObject({ phase: 'ready', problem: null });
  });

  it('does not time out once she has started to hear speech', () => {
    const r = rig();
    listening(r);
    r.proc().say({ type: 'speech-start' });
    vi.advanceTimersByTime(LISTEN_TIMEOUT_MS * 3);
    expect(phase(r)).toBe('hearing');
  });

  it('finishes on request and sends nothing when nothing was heard', () => {
    const r = rig();
    listening(r);
    r.voice.finish();
    expect(phase(r)).toBe('transcribing');
    expect(r.proc().types.at(-1)).toBe('finish');
    r.proc().say({ type: 'transcript', text: '' });
    expect(r.voice.status()).toMatchObject({ phase: 'ready', problem: 'not-heard' });
    expect(r.chatCalls).toEqual([]);
  });

  it('cancels a listening session and drops what was heard', () => {
    const r = rig();
    listening(r);
    r.voice.cancel();
    expect(phase(r)).toBe('ready');
    expect(r.proc().types.at(-1)).toBe('abort');
    vi.advanceTimersByTime(LISTEN_TIMEOUT_MS * 2);
    expect(r.voice.status().problem).toBeNull();
  });

  it('reports a microphone the page could not open', () => {
    const r = rig();
    listening(r);
    r.voice.microphoneFailed();
    expect(r.voice.status()).toMatchObject({ phase: 'ready', problem: 'microphone' });
    vi.advanceTimersByTime(NOTICE_MS * 5);
    expect(r.voice.status().problem).toBe('microphone');
  });
});

describe('her reply', () => {
  it('sends what was said to chat as a spoken message and speaks the reply sentence by sentence', () => {
    const r = rig();
    listening(r);
    said(r, ' What should I wear today? ');
    expect(r.chatCalls).toEqual([{ text: 'What should I wear today?', spoken: true, from: 'companion' }]);
    expect(phase(r)).toBe('speaking');

    chat(r.voice, thinking, streaming('Wear the blue one. It'), streaming('Wear the blue one. It suits you. Ready'));
    expect(r.proc().sent.filter((m) => m.type === 'speak')).toEqual([
      { type: 'speak', utterance: 0, text: 'Wear the blue one.', speed: 1 },
      { type: 'speak', utterance: 1, text: 'It suits you.', speed: 1 },
    ]);
    chat(r.voice, settled());
    expect(r.proc().sent.filter((m) => m.type === 'speak').at(-1)).toEqual({ type: 'speak', utterance: 2, text: 'Ready', speed: 1 });
  });

  it('hands her voice to the companion while it is hers, and drops a chunk of a sentence she was stopped in', () => {
    const r = rig();
    listening(r);
    said(r);
    chat(r.voice, streaming('One. Two. '));
    const chunk = (utterance: number, last = false) => r.proc().say({ type: 'chunk', utterance, samples: new Float32Array(10), sampleRate: 24_000, last });
    chunk(0);
    chunk(0, true);
    chunk(1);
    chunk(7);
    expect(r.speech.map((s) => [s.utterance, s.last])).toEqual([
      [0, false],
      [0, true],
      [1, false],
    ]);
    r.voice.listen('companion');
    chunk(1, true);
    expect(r.speech).toHaveLength(3);
  });

  it('is over, and ready again, once the turn has settled and the companion reported every sentence played', () => {
    const r = rig();
    listening(r);
    said(r);
    chat(r.voice, streaming('One. Two. '), settled());
    expect(phase(r)).toBe('speaking');
    r.voice.played(0);
    expect(phase(r)).toBe('speaking');
    r.voice.played(1);
    expect(r.voice.status()).toMatchObject({ phase: 'ready', problem: null });
    expect(r.statuses.map((s) => s.phase)).toEqual(['starting', 'ready', 'listening', 'hearing', 'transcribing', 'speaking', 'speaking', 'ready']);
  });

  it('tells every window when her voice starts and when it ends, and not again between sentences', () => {
    const r = rig();
    listening(r);
    said(r);
    expect(r.voice.status().saying).toBe(false);
    chat(r.voice, streaming('One. '));
    expect(r.voice.status().saying).toBe(true);
    chat(r.voice, streaming('One. Two. '), settled());
    r.voice.played(0);
    expect(r.voice.status().saying).toBe(true);
    r.voice.played(1);
    expect(r.voice.status().saying).toBe(false);
    expect(r.statuses.filter((s) => s.phase === 'speaking').map((s) => s.saying)).toEqual([false, true]);
  });

  it('ignores what is not a report of a sentence she is waiting on', () => {
    const r = rig();
    listening(r);
    said(r);
    chat(r.voice, streaming('One. '), settled());
    for (const bad of ['0', -1, 1.5, Number.NaN, null, undefined, {}, 99]) r.voice.played(bad);
    expect(phase(r)).toBe('speaking');
  });

  it('sends what was said from the window whose microphone started the listening, so a message she cannot keep goes back there', () => {
    const r = rig();
    listening(r, 'world');
    said(r);
    chat(r.voice, streaming('One. '));
    r.voice.listen('companion');
    said(r, 'And tomorrow?');
    expect(r.chatCalls).toEqual([
      { text: 'What should I wear today?', spoken: true, from: 'world' },
      { text: 'And tomorrow?', spoken: true, from: 'companion' },
    ]);
  });

  it('keeps that window when a microphone is pressed while she is still working out what was said', () => {
    const r = rig();
    listening(r, 'world');
    r.proc().say({ type: 'speech-start' });
    r.proc().say({ type: 'speech-end' });
    r.voice.listen('companion');
    r.proc().say({ type: 'transcript', text: 'What should I wear today?' });
    expect(r.chatCalls).toEqual([{ text: 'What should I wear today?', spoken: true, from: 'world' }]);
  });

  it('speaks nothing for a message the person typed', () => {
    const r = rig();
    r.voice.setEnabled(true);
    r.proc().say({ type: 'ready', sherpa: null });
    chat(r.voice, thinking, streaming('Sure. Here you go. '), settled());
    expect(r.proc().types).toEqual(['init']);
    expect(phase(r)).toBe('ready');
  });

  it('does not miss what chat raises while the message is still being sent', () => {
    const r = rig();
    r.setChat(() => {
      chat(r.voice, settled('no-credentials'));
      return { ok: true };
    });
    listening(r);
    said(r);
    expect(r.proc().sent.filter((m) => m.type === 'speak')).toEqual([{ type: 'speak', utterance: 0, text: 'I’d love to chat, but I can’t reach Claude yet.', speed: 1 }]);
    r.voice.played(0);
    expect(phase(r)).toBe('ready');
  });

  it('puts voice back to ready with a note saying why chat would not take the message', () => {
    const problems = { busy: 'busy', empty: 'not-heard', 'too-long': 'too-long' } as const;
    for (const [error, problem] of Object.entries(problems)) {
      const r = rig();
      r.setChat(() => ({ ok: false, error: error as keyof typeof problems }));
      listening(r);
      said(r);
      expect(r.voice.status(), error).toMatchObject({ phase: 'ready', problem });
    }
  });

  it('closes a sentence she could not speak, so the companion can finish it', () => {
    const r = rig();
    listening(r);
    said(r);
    chat(r.voice, streaming('One. '));
    r.proc().say({ type: 'error', stage: 'speak', utterance: 0, message: 'no voice' });
    expect(r.speech).toEqual([{ utterance: 0, samples: new Float32Array(0), sampleRate: 24_000, last: true }]);
    r.voice.played(0);
    chat(r.voice, settled());
    expect(phase(r)).toBe('ready');
  });

  it('speaks at the rate she is set to, within the limits', () => {
    const r = rig();
    r.voice.setRate(1.3);
    r.voice.setRate('fast');
    r.voice.setRate(Number.NaN);
    expect(r.saved.rate).toBe(1.3);
    expect(r.voice.status().rate).toBe(1.3);
    r.voice.setRate(50);
    expect(r.voice.status().rate).toBe(1.6);
    expect(r.saved.rate).toBe(1.6);
  });
});

describe('pressing the microphone while she speaks', () => {
  it('stops her voice, the chat turn and the queued audio, then listens', () => {
    const r = rig();
    listening(r);
    said(r);
    chat(r.voice, thinking, streaming('One. Two. Thr'));
    const before = r.statuses.length;
    r.voice.listen('companion');
    expect(phase(r)).toBe('listening');
    expect(r.chatStops()).toBe(1);
    expect(r.proc().types.slice(-2)).toEqual(['silence', 'listen']);
    expect(r.statuses.slice(before).map((s) => s.phase)).toEqual(['listening']);
    chat(r.voice, settled('stopped'));
    expect(phase(r)).toBe('listening');
  });

  it('stops a typed turn that is running before it listens', () => {
    const r = rig();
    r.voice.setEnabled(true);
    r.proc().say({ type: 'ready', sherpa: null });
    chat(r.voice, thinking);
    r.voice.listen('companion');
    expect(r.chatStops()).toBe(1);
    expect(phase(r)).toBe('listening');
  });

  it('stops everything on cancel', () => {
    const r = rig();
    listening(r);
    said(r);
    chat(r.voice, streaming('One. '));
    r.voice.cancel();
    expect(r.voice.status()).toMatchObject({ phase: 'ready', problem: null });
    expect(r.chatStops()).toBe(1);
    expect(r.proc().types.at(-1)).toBe('silence');
  });
});

describe('when her page can no longer hold the microphone or play audio', () => {
  it('cancels while she listens, hears or transcribes, and sends nothing', () => {
    const reach: Record<'listening' | 'hearing' | 'transcribing', (r: Rig) => void> = {
      listening: () => undefined,
      hearing: (r) => r.proc().say({ type: 'speech-start' }),
      transcribing: (r) => (r.proc().say({ type: 'speech-start' }), r.proc().say({ type: 'speech-end' })),
    };
    for (const [at, go] of Object.entries(reach)) {
      const r = rig();
      listening(r);
      go(r);
      expect(phase(r)).toBe(at);
      r.voice.companionAway();
      expect(r.voice.status(), at).toMatchObject({ phase: 'ready', problem: null });
      expect(r.proc().types.at(-1), at).toBe('abort');
      r.proc().say({ type: 'transcript', text: 'What should I wear today?' });
      expect(r.chatCalls, at).toEqual([]);
    }
  });

  it('silences her mid-reply, and the chat turn goes on as text', () => {
    const r = rig();
    listening(r);
    said(r);
    chat(r.voice, thinking, streaming('One. Two. '));
    r.voice.companionAway();
    expect(r.voice.status()).toMatchObject({ phase: 'ready', problem: null });
    expect(r.proc().types.at(-1)).toBe('silence');
    expect(r.chatStops()).toBe(0);
    r.proc().say({ type: 'chunk', utterance: 1, samples: new Float32Array(10), sampleRate: 24_000, last: true });
    expect(r.speech).toEqual([]);
  });
});

describe('when the speech process fails', () => {
  it('reports a crash, does not restart it by itself, and starts again when turned on again', () => {
    const r = rig();
    listening(r);
    r.proc().events.exit();
    expect(r.voice.status()).toMatchObject({ enabled: true, phase: 'failed', problem: 'process' });
    expect(r.processes).toHaveLength(1);
    r.voice.audio(frame());
    vi.advanceTimersByTime(LISTEN_TIMEOUT_MS * 2);
    expect(phase(r)).toBe('failed');

    r.voice.setEnabled(true);
    expect(phase(r)).toBe('starting');
    expect(r.processes).toHaveLength(2);
  });

  it('fails with the models problem when the process could not load them, and ends it', () => {
    const r = rig();
    r.voice.setEnabled(true);
    r.proc().say({ type: 'error', stage: 'init', message: 'bad model' });
    expect(r.voice.status()).toMatchObject({ phase: 'failed', problem: 'models' });
    expect(r.processes[0]!.killed).toBe(1);
  });

  it('stays ready when only the recogniser failed on one utterance', () => {
    const r = rig();
    listening(r);
    r.proc().say({ type: 'speech-start' });
    r.proc().say({ type: 'speech-end' });
    r.proc().say({ type: 'error', stage: 'listen', message: 'decode failed' });
    expect(r.voice.status()).toMatchObject({ phase: 'ready', problem: 'engine' });
  });

  it('drops what the process sends that does not parse, and says so', () => {
    const r = rig();
    r.voice.setEnabled(true);
    r.proc().say({ type: 'ready', sherpa: 5 });
    r.proc().say('hello');
    r.proc().say({ type: 'chunk', utterance: 0, samples: [1, 2], sampleRate: 24_000, last: true });
    expect(phase(r)).toBe('starting');
    expect(r.logged.filter((l) => l.includes('unreadable'))).toHaveLength(3);
  });

  it('ignores a message from a process that was replaced', () => {
    const r = rig();
    r.voice.setEnabled(true);
    const old = r.proc();
    r.proc().events.exit();
    r.voice.setEnabled(true);
    old.say({ type: 'ready', sherpa: null });
    expect(phase(r)).toBe('starting');
    expect(r.processes).toHaveLength(2);
  });
});

describe('quitting', () => {
  it('ends the process, the timers and a running download', () => {
    const r = rig();
    listening(r);
    r.voice.stop();
    expect(r.proc().killed).toBe(1);
    expect(r.store.cancel).toHaveBeenCalled();
    vi.advanceTimersByTime(LISTEN_TIMEOUT_MS * 2);
    expect(r.voice.status().problem).toBeNull();
  });
});
