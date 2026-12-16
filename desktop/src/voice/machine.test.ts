// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { VOICE_RATE, type VoicePhase, type VoiceProblem } from '../../../src/platform/contract';
import { trayTooltip } from '../../../src/voice/labels';
import { LISTEN_TIMEOUT_MS, NOTICE_MS, TEST_MS, initialMachine, isSaying, listenCause, microphoneUse, reduce, type Effect, type Event, type Machine, type Reply } from './machine';
import { FRESH } from './sentences';

const AWAY: Event[] = [
  { type: 'speech-start' },
  { type: 'speech-end' },
  { type: 'transcript', text: 'hello' },
  { type: 'engine-ready' },
  { type: 'played', utterance: 1 },
  { type: 'heard-nothing' },
  { type: 'chat-streaming', text: 'Hi.' },
  { type: 'sent', result: 'ok' },
  { type: 'companion-away' },
];

const idle: Reply = { turn: 'running', cursor: FRESH, text: '', unplayed: [], saying: false, deaf: false };
const SESSION: readonly VoicePhase[] = ['listening', 'hearing', 'transcribing'];
const at = (phase: VoicePhase, patch: Partial<Machine> & { reply?: Reply } = {}): Machine =>
  ({ ...initialMachine(1, true), phase, ...(phase === 'speaking' ? { reply: idle } : {}), ...(SESSION.includes(phase) ? { from: 'companion', by: 'press' } : {}), ...patch }) as Machine;
const speaking = (reply: Partial<Reply> = {}, patch: Partial<Machine> = {}) => at('speaking', { ...patch, reply: { ...idle, ...reply } });

const timer = (name: 'listen' | 'notice' | 'test', ms: number | null): Effect => ({ type: 'timer', name, ms });
const step = (m: Machine, ...events: Event[]) => {
  const effects: Effect[] = [];
  let machine = m;
  for (const e of events) {
    const next = reduce(machine, e);
    machine = next.machine;
    effects.push(...next.effects);
  }
  return { machine, effects, phase: machine.phase, problem: machine.problem };
};
const effectsOf = (m: Machine, e: Event) => reduce(m, e).effects;
const types = (effects: readonly Effect[]) => effects.map((e) => e.type);

describe('turning voice on and off', () => {
  it('starts the speech process when the models are there, and waits for them when they are not', () => {
    expect(step(at('off'), { type: 'enable' })).toMatchObject({ phase: 'starting', effects: [{ type: 'start-engine' }] });
    expect(step(at('off', { modelsReady: false }), { type: 'enable' })).toMatchObject({ phase: 'needs-models', effects: [] });
  });

  it('waits in needs-models until the last model lands, then starts', () => {
    const waiting = at('needs-models', { modelsReady: false });
    expect(step(waiting, { type: 'models', ready: false })).toMatchObject({ phase: 'needs-models', effects: [] });
    expect(step(waiting, { type: 'models', ready: true })).toMatchObject({ phase: 'starting', effects: [{ type: 'start-engine' }] });
  });

  it('becomes ready when the process says so, and fails when its models would not load', () => {
    expect(step(at('starting'), { type: 'engine-ready' }).phase).toBe('ready');
    expect(step(at('starting'), { type: 'engine-failed' })).toMatchObject({ phase: 'failed', problem: 'models', effects: [{ type: 'stop-engine' }, timer('listen', null)] });
  });

  it('turns off from every phase, ending the process and every timer, and leaves the chat turn alone', () => {
    for (const phase of ['needs-models', 'starting', 'ready', 'listening', 'hearing', 'transcribing', 'speaking', 'failed'] as const) {
      const { phase: now, effects } = step(at(phase), { type: 'disable' });
      expect(now, phase).toBe('off');
      expect(types(effects), phase).toContain('stop-engine');
      expect(types(effects), phase).not.toContain('chat-stop');
    }
    expect(step(at('off'), { type: 'disable' })).toMatchObject({ phase: 'off', effects: [] });
    expect(effectsOf(speaking(), { type: 'disable' })).toContainEqual({ type: 'engine-silence' });
  });

  it('retries from failed when turned on again', () => {
    expect(step(at('failed', { problem: 'process' }), { type: 'enable' })).toMatchObject({ phase: 'starting', problem: null, effects: [{ type: 'start-engine' }] });
    expect(step(at('failed', { modelsReady: false }), { type: 'enable' }).phase).toBe('needs-models');
  });

  it('ignores a command the phase has no use for, instead of moving anywhere', () => {
    for (const phase of ['off', 'needs-models', 'starting', 'ready', 'failed'] as const) {
      for (const event of AWAY.filter((e) => !(phase === 'starting' && e.type === 'engine-ready'))) {
        const m = at(phase);
        expect(reduce(m, event), `${phase} / ${event.type}`).toEqual({ machine: m, effects: [] });
      }
    }
  });
});

describe('listening', () => {
  it('opens a listening session with an eight-second wait for the first word', () => {
    expect(step(at('ready'), { type: 'listen', from: 'companion' })).toMatchObject({ phase: 'listening', problem: null, effects: [{ type: 'engine-listen', carry: false }, timer('listen', LISTEN_TIMEOUT_MS)] });
    expect(LISTEN_TIMEOUT_MS).toBe(8_000);
  });

  it('stops a chat turn that is running, typed or not, before it listens', () => {
    expect(types(effectsOf(at('ready', { chatBusy: true }), { type: 'listen', from: 'companion' }))).toEqual(['chat-stop', 'engine-listen', 'timer']);
    expect(types(effectsOf(at('ready'), { type: 'listen', from: 'companion' }))).toEqual(['engine-listen', 'timer']);
  });

  it('times out with nothing heard: back to ready with a note that clears itself', () => {
    const timedOut = step(at('listening'), { type: 'heard-nothing' });
    expect(timedOut).toMatchObject({ phase: 'ready', problem: 'not-heard', effects: [{ type: 'engine-abort' }, timer('notice', NOTICE_MS)] });
    expect(step(timedOut.machine, { type: 'notice-expired' })).toMatchObject({ phase: 'ready', problem: null });
  });

  it('hears speech start, which ends the wait', () => {
    expect(step(at('listening'), { type: 'speech-start' })).toMatchObject({ phase: 'hearing', effects: [timer('listen', null)] });
    expect(step(at('hearing'), { type: 'heard-nothing' }).phase).toBe('hearing');
  });

  it('moves from hearing to transcribing when the speech ends, then sends what was said', () => {
    expect(step(at('hearing'), { type: 'speech-end' }).phase).toBe('transcribing');
    const sent = step(at('transcribing'), { type: 'transcript', text: '  What should I wear today? ' });
    expect(sent).toMatchObject({ phase: 'speaking', problem: null, effects: [{ type: 'chat-send', text: 'What should I wear today?' }] });
  });

  it('transcribes now when finished, from listening or hearing', () => {
    expect(step(at('listening'), { type: 'finish' })).toMatchObject({ phase: 'transcribing', effects: [timer('listen', null), { type: 'engine-finish' }] });
    expect(step(at('hearing'), { type: 'finish' })).toMatchObject({ phase: 'transcribing', effects: [{ type: 'engine-finish' }] });
  });

  it.each(['', '   ', '[BLANK_AUDIO]', '...', 'uh'])('does not send a transcript of %j', (text) => {
    expect(step(at('transcribing'), { type: 'transcript', text })).toMatchObject({ phase: 'ready', problem: 'not-heard', effects: [timer('notice', NOTICE_MS)] });
  });

  it('takes a transcript that arrives early, without waiting for the speech-end it implies', () => {
    expect(step(at('hearing'), { type: 'transcript', text: 'hello' }).phase).toBe('speaking');
    expect(step(at('listening'), { type: 'transcript', text: '' })).toMatchObject({ phase: 'ready', problem: 'not-heard' });
  });

  it('cancels from every phase that listens, dropping what was heard and sending nothing', () => {
    for (const phase of ['listening', 'hearing', 'transcribing'] as const) {
      const done = step(at(phase), { type: 'cancel' }, { type: 'transcript', text: 'hello' });
      expect(done.phase, phase).toBe('ready');
      expect(done.effects, phase).toContainEqual({ type: 'engine-abort' });
      expect(types(done.effects), phase).not.toContain('chat-send');
    }
  });

  it('ends with the microphone problem when the page could not open the device', () => {
    for (const phase of ['listening', 'hearing'] as const) {
      expect(step(at(phase), { type: 'microphone-failed' })).toMatchObject({ phase: 'ready', problem: 'microphone', effects: expect.arrayContaining([{ type: 'engine-abort' }]) });
    }
    expect(types(step(at('listening'), { type: 'microphone-failed' }).effects)).not.toContain('notice');
    expect(step(at('ready'), { type: 'microphone-failed' }).phase).toBe('ready');
  });

  it('reports a recogniser that could not run as an engine problem that passes, not as models that would not load', () => {
    expect(step(at('transcribing'), { type: 'listen-failed' })).toMatchObject({ phase: 'ready', problem: 'engine', effects: [timer('notice', NOTICE_MS)] });
  });
});

describe('a crash', () => {
  it('fails every phase that has the process up, and says so', () => {
    for (const phase of ['starting', 'ready', 'listening', 'hearing', 'transcribing', 'speaking'] as const) {
      expect(step(at(phase), { type: 'engine-exit' }), phase).toMatchObject({ phase: 'failed', problem: 'process' });
    }
    expect(types(step(at('listening'), { type: 'engine-exit' }).effects)).toContain('timer');
  });

  it('stops only her voice when it crashes mid-reply, not the chat turn', () => {
    const crash = step(speaking({ turn: 'running' }), { type: 'engine-exit' });
    expect(crash.effects).toContainEqual({ type: 'engine-silence' });
    expect(types(crash.effects)).not.toContain('chat-stop');
  });

  it('ignores an exit the controller asked for, which arrives when there is no process', () => {
    for (const phase of ['off', 'needs-models', 'failed'] as const) expect(step(at(phase), { type: 'engine-exit' }).phase).toBe(phase);
  });
});

describe('saying', () => {
  const says = (...events: Event[]) => isSaying(step(speaking(), ...events).machine);

  it('is false before her first sentence goes to the engine, while Claude is still working', () => {
    expect(says()).toBe(false);
    expect(says({ type: 'chat-streaming', text: 'Let me think about that' })).toBe(false);
  });

  it('turns true with the first sentence and stays true between sentences until the reply ends', () => {
    expect(says({ type: 'chat-streaming', text: 'One. Two' })).toBe(true);
    expect(says({ type: 'chat-streaming', text: 'One. Two' }, { type: 'played', utterance: 0 })).toBe(true);
    expect(says({ type: 'chat-streaming', text: 'One. ' }, { type: 'played', utterance: 0 }, { type: 'chat-action' })).toBe(true);
  });

  it('turns false when the last sentence has played', () => {
    const done = step(speaking(), { type: 'chat-streaming', text: 'One. Two. ' }, { type: 'chat-settled', problem: null }, { type: 'played', utterance: 0 });
    expect(isSaying(done.machine)).toBe(true);
    expect(isSaying(step(done.machine, { type: 'played', utterance: 1 }).machine)).toBe(false);
  });

  it('turns false the moment she is silenced, cancelled, or turned off', () => {
    const talking: Event[] = [{ type: 'chat-streaming', text: 'One. Two. ' }];
    for (const stop of [{ type: 'cancel' }, { type: 'disable' }, { type: 'companion-away' }, { type: 'chat-reset' }, { type: 'chat-settled', problem: 'stopped' }, { type: 'listen', from: 'companion' }] as const) {
      expect(says(...talking, stop), stop.type).toBe(false);
    }
  });

  it('is true for her spoken line when the turn failed, and never outside speaking', () => {
    expect(says({ type: 'chat-settled', problem: 'no-credentials' })).toBe(true);
    for (const phase of ['off', 'ready', 'listening', 'hearing', 'transcribing'] as const) expect(isSaying(at(phase)), phase).toBe(false);
  });
});

describe('her reply', () => {
  it('numbers each sentence from where the last left off, at the current speaking rate', () => {
    const first = step(speaking({}, { rate: 1.25, nextUtterance: 7 }), { type: 'chat-streaming', text: 'Hello Ada. How are you? I was' });
    expect(first.effects).toEqual([
      { type: 'engine-speak', utterance: 7, text: 'Hello Ada.', speed: 1.25 },
      { type: 'engine-speak', utterance: 8, text: 'How are you?', speed: 1.25 },
    ]);
    expect(first.machine).toMatchObject({ nextUtterance: 9, reply: { unplayed: [7, 8] } });
    const more = step(first.machine, { type: 'chat-streaming', text: 'Hello Ada. How are you? I was thinking.' }, { type: 'chat-settled', problem: null });
    expect(more.effects).toEqual([{ type: 'engine-speak', utterance: 9, text: 'I was thinking.', speed: 1.25 }]);
  });

  it('speaks what is left when a tool call ends a round, then starts the next round from empty text', () => {
    const round = step(speaking(), { type: 'chat-streaming', text: 'On it. One moment' }, { type: 'chat-action' }, { type: 'chat-streaming', text: 'Done. It is set.' }, { type: 'chat-settled', problem: null });
    expect(round.effects.map((e) => (e.type === 'engine-speak' ? e.text : e.type))).toEqual(['On it.', 'One moment', 'Done.', 'It is set.']);
  });

  it('is finished when the turn has settled and every sentence has been reported played, and not before', () => {
    const talking = step(speaking(), { type: 'chat-streaming', text: 'One. Two. ' });
    expect(talking.machine).toMatchObject({ reply: { unplayed: [0, 1] } });
    const settled = step(talking.machine, { type: 'chat-settled', problem: null });
    expect(settled.phase).toBe('speaking');
    expect(step(settled.machine, { type: 'played', utterance: 0 }).phase).toBe('speaking');
    expect(step(settled.machine, { type: 'played', utterance: 0 }, { type: 'played', utterance: 1 }).phase).toBe('ready');
    const late = reduce(settled.machine, { type: 'played', utterance: 99 });
    expect(late).toEqual({ machine: settled.machine, effects: [] });
  });

  it('is finished at once when the turn settles with nothing to say', () => {
    expect(step(speaking(), { type: 'chat-settled', problem: null }).phase).toBe('ready');
  });

  it('is not finished while the turn still runs, even with nothing waiting to play', () => {
    const quiet = step(speaking(), { type: 'chat-streaming', text: 'One. ' }, { type: 'played', utterance: 0 });
    expect(quiet.phase).toBe('speaking');
  });

  it('says her in-character line when the turn failed before she said anything, and not for a stop', () => {
    const failed = step(speaking(), { type: 'chat-settled', problem: 'no-credentials' });
    expect(failed.effects).toEqual([{ type: 'engine-speak', utterance: 0, text: 'I’d love to chat, but I can’t reach Claude yet.', speed: 1 }]);
    expect(types(step(speaking(), { type: 'chat-settled', problem: 'stopped' }).effects)).not.toContain('engine-speak');
    const partial = step(speaking(), { type: 'chat-streaming', text: 'Well. ' }, { type: 'chat-settled', problem: 'offline' });
    expect(partial.effects.map((e) => e.type)).toEqual(['engine-speak']);
  });

  it('falls silent when the turn is stopped from the chat, dropping what is queued', () => {
    const talking = step(speaking(), { type: 'chat-streaming', text: 'One. Two. Thr' }).machine;
    expect(step(talking, { type: 'chat-settled', problem: 'stopped' })).toMatchObject({ phase: 'ready', problem: null, effects: [{ type: 'engine-silence' }] });
  });

  it('speaks a reply cut short, since what was written is whole sentences', () => {
    const cut = step(speaking(), { type: 'chat-streaming', text: 'A long answer that was cut sho' }, { type: 'chat-settled', problem: 'cut-short' });
    expect(cut.effects).toEqual([{ type: 'engine-speak', utterance: 0, text: 'A long answer that was cut sho', speed: 1 }]);
  });

  it('closes a sentence whose speech failed, so the companion can report it played', () => {
    const talking = step(speaking(), { type: 'chat-streaming', text: 'One. ' }).machine;
    expect(step(talking, { type: 'speak-failed', utterance: 0 }).effects).toEqual([{ type: 'close-utterance', utterance: 0 }]);
    expect(step(talking, { type: 'speak-failed', utterance: 5 }).effects).toEqual([]);
  });

  it('puts the reply back to ready when chat would not take the message, saying why', () => {
    expect(step(speaking(), { type: 'sent', result: 'busy' })).toMatchObject({ phase: 'ready', problem: 'busy', effects: [timer('notice', NOTICE_MS)] });
    expect(step(speaking(), { type: 'sent', result: 'empty' })).toMatchObject({ phase: 'ready', problem: 'not-heard', effects: [timer('notice', NOTICE_MS)] });
    expect(step(speaking(), { type: 'sent', result: 'too-long' })).toMatchObject({ phase: 'ready', problem: 'too-long', effects: [timer('notice', NOTICE_MS)] });
    expect(step(speaking(), { type: 'sent', result: 'ok' }).phase).toBe('speaking');
  });

  it('is dropped when the conversation is reset', () => {
    expect(step(speaking(), { type: 'chat-reset' })).toMatchObject({ phase: 'ready', effects: [{ type: 'engine-silence' }] });
  });
});

describe('a typed turn that starts while she plays out the end of her reply', () => {
  const settledWithTwoToPlay = () => {
    const done = step(speaking(), { type: 'chat-streaming', text: 'Try the linen shirt. It suits the weather.' }, { type: 'chat-settled', problem: null });
    expect(done.machine).toMatchObject({ phase: 'speaking', reply: { turn: 'settled', unplayed: [0, 1] } });
    return done.machine;
  };

  it('is not spoken, even when it calls a tool', () => {
    const typed = step(
      settledWithTwoToPlay(),
      { type: 'chat-thinking' },
      { type: 'chat-streaming', text: 'Let me set that reminder.' },
      { type: 'chat-action' },
      { type: 'chat-streaming', text: 'Done. I set it for five.' },
      { type: 'chat-settled', problem: null },
    );
    expect(typed.effects.filter((e) => e.type === 'engine-speak')).toEqual([]);
    expect(step(typed.machine, { type: 'played', utterance: 0 }, { type: 'played', utterance: 1 }).phase).toBe('ready');
  });

  it('does not speak her line for its failure, nor cut her off when it is stopped', () => {
    expect(step(settledWithTwoToPlay(), { type: 'chat-thinking' }, { type: 'chat-settled', problem: 'offline' }).effects).toEqual([]);
    expect(step(settledWithTwoToPlay(), { type: 'chat-thinking' }, { type: 'chat-settled', problem: 'stopped' })).toMatchObject({ phase: 'speaking', effects: [] });
  });
});

describe('when her page can no longer hold the microphone or play audio', () => {
  it('cancels a listening session: nothing is sent, and a transcript that comes later is dropped', () => {
    for (const phase of ['listening', 'hearing', 'transcribing'] as const) {
      const away = step(at(phase), { type: 'companion-away' }, { type: 'transcript', text: 'hello' });
      expect(away.phase, phase).toBe('ready');
      expect(away.effects, phase).toContainEqual({ type: 'engine-abort' });
      expect(types(away.effects), phase).not.toContain('chat-send');
    }
    expect(effectsOf(at('listening'), { type: 'companion-away' })).toContainEqual(timer('listen', null));
  });

  it('silences her reply and leaves the chat turn to finish as text', () => {
    const talking = step(speaking(), { type: 'chat-streaming', text: 'One. Two. Thr' }).machine;
    const away = step(talking, { type: 'companion-away' });
    expect(away).toMatchObject({ phase: 'ready', problem: null, effects: [{ type: 'engine-silence' }] });
    expect(step(away.machine, { type: 'chat-streaming', text: 'One. Two. Three.' }, { type: 'chat-settled', problem: null }).effects).toEqual([]);
  });
});

describe('pressing the microphone while she is speaking', () => {
  it('stops her voice and the chat turn, then listens', () => {
    const talking = step(speaking(), { type: 'chat-streaming', text: 'One. Two' }).machine;
    const pressed = step(talking, { type: 'listen', from: 'companion' });
    expect(pressed).toMatchObject({ phase: 'listening', problem: null });
    expect(pressed.effects).toEqual([{ type: 'engine-silence' }, { type: 'chat-stop' }, { type: 'engine-listen', carry: false }, timer('listen', LISTEN_TIMEOUT_MS)]);
    expect(step(pressed.machine, { type: 'played', utterance: 0 }).phase).toBe('listening');
    expect(step(pressed.machine, { type: 'chat-streaming', text: 'One. Two. Three.' }).phase).toBe('listening');
    expect(step(pressed.machine, { type: 'chat-settled', problem: 'stopped' }).phase).toBe('listening');
  });

  it('does not stop a chat turn that already settled, only the audio still playing', () => {
    const settled = step(speaking(), { type: 'chat-streaming', text: 'One. ' }, { type: 'chat-settled', problem: null }).machine;
    expect(step(settled, { type: 'listen', from: 'companion' }).effects).toEqual([{ type: 'engine-silence' }, { type: 'engine-listen', carry: false }, timer('listen', LISTEN_TIMEOUT_MS)]);
  });

  it('stops her voice and the chat turn on cancel (her Stop button), without listening', () => {
    expect(step(speaking(), { type: 'cancel' })).toMatchObject({ phase: 'ready', effects: [{ type: 'engine-silence' }, { type: 'chat-stop' }] });
  });
});

describe('what does not depend on the phase', () => {
  it('keeps the speaking rate within what the slider allows', () => {
    const rate = (r: number) => reduce(at('ready'), { type: 'rate', rate: r }).machine.rate;
    expect(rate(1.2)).toBe(1.2);
    expect(rate(9)).toBe(VOICE_RATE.max);
    expect(rate(0.01)).toBe(VOICE_RATE.min);
    expect(rate(Number.NaN)).toBe(VOICE_RATE.normal);
  });

  it('remembers a failed download while voice is waiting for models, and not otherwise', () => {
    expect(step(at('off', { modelsReady: false }), { type: 'download-failed' }).problem).toBe('download');
    expect(step(at('needs-models', { modelsReady: false }), { type: 'download-failed' }).problem).toBe('download');
    expect(step(at('ready'), { type: 'download-failed' }).problem).toBeNull();
  });

  it('clears the last try’s problem when the person starts another command', () => {
    const problems: VoiceProblem[] = ['not-heard', 'busy', 'microphone', 'download'];
    for (const problem of problems) {
      expect(step(at('ready', { problem }), { type: 'listen', from: 'companion' }).problem, problem).toBeNull();
      expect(step(at('off', { problem }), { type: 'download-started' }).problem, problem).toBeNull();
    }
    expect(step(at('ready', { problem: 'not-heard' }), { type: 'engine-ready' }).problem).toBe('not-heard');
  });

  it('clears a problem for a test only when the test starts, in ready', () => {
    expect(step(at('ready', { problem: 'microphone' }), { type: 'test' }).problem).toBeNull();
    expect(step(at('failed', { problem: 'process' }), { type: 'test' })).toMatchObject({ phase: 'failed', problem: 'process' });
    expect(step(at('needs-models', { problem: 'download' }), { type: 'test' }).problem).toBe('download');
    expect(step(at('ready', { problem: 'microphone', shown: false }), { type: 'test' }).problem).toBe('microphone');
  });

  it('lets only the passing notes clear themselves', () => {
    expect(step(at('ready', { problem: 'not-heard' }), { type: 'notice-expired' }).problem).toBeNull();
    expect(step(at('ready', { problem: 'busy' }), { type: 'notice-expired' }).problem).toBeNull();
    expect(step(at('ready', { problem: 'microphone' }), { type: 'notice-expired' }).problem).toBe('microphone');
    expect(step(at('failed', { problem: 'process' }), { type: 'notice-expired' }).problem).toBe('process');
  });

  it('follows whether a chat turn is running, whoever started it', () => {
    const turn = step(at('ready'), { type: 'chat-thinking' });
    expect(turn.machine.chatBusy).toBe(true);
    expect(step(turn.machine, { type: 'chat-settled', problem: null }).machine.chatBusy).toBe(false);
  });

  it('knows whether the models are there, in every phase', () => {
    expect(step(at('ready'), { type: 'models', ready: false }).machine.modelsReady).toBe(false);
    expect(step(at('off', { modelsReady: false }), { type: 'models', ready: true }).machine.modelsReady).toBe(true);
  });
});

const WAKE_ON = { wake: true, wakeModel: true } as const;
const watches = (effects: readonly Effect[]) => effects.filter((e) => e.type === 'engine-watch');

describe('what the microphone is for', () => {
  it('is closed by default in every phase, so nothing opens it that the person did not switch on', () => {
    const all: VoicePhase[] = ['off', 'needs-models', 'starting', 'ready', 'listening', 'hearing', 'transcribing', 'speaking', 'failed'];
    expect(initialMachine(1, true)).toMatchObject({ interrupt: false, wake: false });
    for (const phase of all) expect(microphoneUse(at(phase, phase === 'speaking' ? { reply: { ...idle, saying: true } } : {})), phase).toBe(phase === 'listening' || phase === 'hearing' ? 'utterance' : 'none');
  });

  it('is the wake word only while she is ready and every condition holds', () => {
    expect(microphoneUse(at('ready', WAKE_ON))).toBe('wake-word');
    const broken: Partial<Machine>[] = [{ wake: false }, { wakeModel: false }, { shown: false }, { chatBusy: true }, { wakePaused: true }, { contextPaused: true }, { wakeFailed: 'spotter' }];
    for (const patch of broken) expect(microphoneUse(at('ready', { ...WAKE_ON, ...patch })), JSON.stringify(patch)).toBe('none');
    for (const phase of ['off', 'needs-models', 'starting', 'transcribing', 'failed'] as const) expect(microphoneUse(at(phase, WAKE_ON)), phase).toBe('none');
  });

  it('is interruption only while she is saying a reply, the switch is on and her page could open the microphone', () => {
    expect(microphoneUse(speaking({ saying: true }, { interrupt: true }))).toBe('interrupt');
    expect(microphoneUse(speaking({ saying: false }, { interrupt: true }))).toBe('none');
    expect(microphoneUse(speaking({ saying: true }, { interrupt: false }))).toBe('none');
    expect(microphoneUse(speaking({ saying: true, deaf: true }, { interrupt: true }))).toBe('none');
  });

  it('is the test while one runs in ready, and the test beats the wake word', () => {
    expect(microphoneUse(at('ready', { ...WAKE_ON, testing: true }))).toBe('test');
  });

  it('remembers what opened a listen while the microphone is open for it, so the tray and the banner can say why', () => {
    const woken = step(at('ready', WAKE_ON), { type: 'wake-heard' }).machine;
    const interrupted = step(speaking({ saying: true }, { interrupt: true }), { type: 'barge-in' }).machine;
    const pressed = step(at('ready', WAKE_ON), { type: 'listen', from: 'world' }).machine;
    expect([listenCause(woken), listenCause(interrupted), listenCause(pressed)]).toEqual(['wake-word', 'interrupt', 'press']);
    expect(listenCause(step(woken, { type: 'speech-start' }).machine)).toBe('wake-word');
    expect(listenCause(step(woken, { type: 'speech-start' }, { type: 'speech-end' }).machine)).toBeNull();
    expect(listenCause(at('ready', WAKE_ON))).toBeNull();
    const tooltip = (m: Machine) => trayTooltip({ microphone: microphoneUse(m), startedBy: listenCause(m) });
    expect([tooltip(woken), tooltip(interrupted), tooltip(pressed)]).toEqual(['ORCA: Listening because you said “Hey Orca”', 'ORCA: Listening because you spoke over her', 'ORCA']);
  });
});

describe('the watch follows the microphone, in one place', () => {
  it('starts the wake-word watch when she becomes ready, and stops it when she listens', () => {
    const up = step(at('starting', WAKE_ON), { type: 'engine-ready' });
    expect(watches(up.effects)).toEqual([{ type: 'engine-watch', use: 'wake-word' }]);
    const heard = step(up.machine, { type: 'listen', from: 'companion' });
    expect(heard.effects.at(-1)).toEqual({ type: 'engine-watch', use: null });
  });

  it('starts it when the switch, the model, her window or a resume makes it true, and stops it when they stop', () => {
    const off = at('ready', { wake: false, wakeModel: false, shown: false });
    const on = step(off, { type: 'set-wake', on: true }, { type: 'wake-model', ready: true });
    expect(watches(on.effects)).toEqual([]);
    const shown = step(on.machine, { type: 'window', shown: true });
    expect(watches(shown.effects)).toEqual([{ type: 'engine-watch', use: 'wake-word' }]);
    expect(watches(step(shown.machine, { type: 'wake-paused', paused: true }).effects)).toEqual([{ type: 'engine-watch', use: null }]);
    const paused = step(shown.machine, { type: 'wake-paused', paused: true }).machine;
    expect(watches(step(paused, { type: 'wake-paused', paused: false }).effects)).toEqual([{ type: 'engine-watch', use: 'wake-word' }]);
    expect(watches(step(shown.machine, { type: 'context-paused', paused: true }).effects)).toEqual([{ type: 'engine-watch', use: null }]);
    expect(watches(step(shown.machine, { type: 'window', shown: false }).effects)).toEqual([{ type: 'engine-watch', use: null }]);
    expect(watches(step(shown.machine, { type: 'set-wake', on: false }).effects)).toEqual([{ type: 'engine-watch', use: null }]);
    expect(watches(step(shown.machine, { type: 'disable' }).effects)).toEqual([{ type: 'engine-watch', use: null }]);
  });

  it('adds no watch when the microphone use did not move', () => {
    expect(watches(effectsOf(at('ready', WAKE_ON), { type: 'rate', rate: 1.2 }))).toEqual([]);
    expect(watches(effectsOf(at('ready'), { type: 'set-wake', on: false }))).toEqual([]);
    expect(watches(effectsOf(at('ready', WAKE_ON), { type: 'set-interrupt', on: true }))).toEqual([]);
  });

  it('watches for interruption once her voice has begun, and stops when her turn ends', () => {
    const quiet = speaking({ saying: false }, { interrupt: true });
    const begun = step(quiet, { type: 'chat-streaming', text: 'Hello there. And more.' });
    expect(watches(begun.effects)).toEqual([{ type: 'engine-watch', use: 'interrupt' }]);
    expect(watches(step(begun.machine, { type: 'cancel' }).effects)).toEqual([{ type: 'engine-watch', use: null }]);
    expect(watches(step(begun.machine, { type: 'set-interrupt', on: false }).effects)).toEqual([{ type: 'engine-watch', use: null }]);
  });

  it('hands over from interruption to the wake word when her reply ends', () => {
    const talking = speaking({ saying: true, turn: 'settled', unplayed: [1] }, { interrupt: true, ...WAKE_ON });
    const done = step(talking, { type: 'played', utterance: 1 });
    expect(done.phase).toBe('ready');
    expect(watches(done.effects)).toEqual([{ type: 'engine-watch', use: 'wake-word' }]);
  });
});

describe('interruption', () => {
  const talking = (patch: Partial<Machine> = {}) => speaking({ saying: true, text: 'Hi. More', unplayed: [0], turn: 'running' }, { interrupt: true, ...patch });

  it('stops her voice and her turn and listens, carrying the words that interrupted her', () => {
    const { phase, effects } = step(talking({ chatBusy: true }), { type: 'barge-in' });
    expect(phase).toBe('listening');
    expect(effects).toEqual([{ type: 'engine-silence' }, { type: 'chat-stop' }, { type: 'engine-listen', carry: true }, timer('listen', LISTEN_TIMEOUT_MS), { type: 'engine-watch', use: null }]);
  });

  it('does the same as pressing the microphone, except for carrying the words', () => {
    const pressed = step(talking(), { type: 'listen', from: 'companion' });
    const spoken = step(talking(), { type: 'barge-in' });
    expect(spoken.effects.filter((e) => e.type !== 'engine-listen')).toEqual(pressed.effects.filter((e) => e.type !== 'engine-listen'));
    expect(pressed.effects.find((e) => e.type === 'engine-listen')).toEqual({ type: 'engine-listen', carry: false });
  });

  it('ignores a late report once the switch is off, her voice has stopped, or she is doing anything else', () => {
    expect(step(talking({ interrupt: false }), { type: 'barge-in' })).toMatchObject({ phase: 'speaking', effects: [] });
    expect(step(speaking({ saying: false }, { interrupt: true }), { type: 'barge-in' }).phase).toBe('speaking');
    expect(step(speaking({ saying: true, deaf: true }, { interrupt: true }), { type: 'barge-in' }).phase).toBe('speaking');
    for (const phase of ['ready', 'listening', 'hearing', 'transcribing', 'off', 'failed'] as const) expect(step(at(phase, { interrupt: true }), { type: 'barge-in' }).phase, phase).toBe(phase);
  });

  it('gives up listening for an interruption when her page could not open the microphone, for this reply only', () => {
    const lost = step(talking(), { type: 'microphone-failed' });
    expect(lost.phase).toBe('speaking');
    expect(microphoneUse(lost.machine)).toBe('none');
    expect(watches(lost.effects)).toEqual([{ type: 'engine-watch', use: null }]);
    expect(step(lost.machine, { type: 'cancel' }).phase).toBe('ready');
  });
});

describe('the wake word', () => {
  it('listens as the microphone button does, from her page', () => {
    const { phase, effects } = step(at('ready', WAKE_ON), { type: 'wake-heard' });
    expect(phase).toBe('listening');
    expect(effects).toEqual([{ type: 'engine-listen', carry: false }, timer('listen', LISTEN_TIMEOUT_MS), { type: 'engine-watch', use: null }]);
  });

  it('closes while she answers a typed message, so a hit cannot throw that reply away, and opens again when the turn ends', () => {
    const typed = step(at('ready', WAKE_ON), { type: 'chat-thinking' });
    expect(microphoneUse(typed.machine)).toBe('none');
    expect(watches(typed.effects)).toEqual([{ type: 'engine-watch', use: null }]);
    const streaming = step(typed.machine, { type: 'chat-streaming', text: 'Here is a long answer you typed for. It goes on.' });
    const late = step(streaming.machine, { type: 'wake-heard' });
    expect(late).toMatchObject({ phase: 'ready', effects: [] });
    const done = step(streaming.machine, { type: 'chat-settled', problem: null });
    expect(microphoneUse(done.machine)).toBe('wake-word');
    expect(watches(done.effects)).toEqual([{ type: 'engine-watch', use: 'wake-word' }]);
  });

  it('ignores a late hearing once it is paused, off, hidden, or she is busy', () => {
    const late: Partial<Machine>[] = [{ wakePaused: true }, { contextPaused: true }, { wake: false }, { shown: false }, { wakeFailed: 'spotter' }, { testing: true }, { chatBusy: true }];
    for (const patch of late) expect(step(at('ready', { ...WAKE_ON, ...patch }), { type: 'wake-heard' }).phase, JSON.stringify(patch)).toBe('ready');
    for (const phase of ['listening', 'hearing', 'transcribing', 'off', 'failed', 'starting'] as const) expect(step(at(phase, WAKE_ON), { type: 'wake-heard' }).phase, phase).toBe(phase);
    expect(step(speaking({ saying: true }, WAKE_ON), { type: 'wake-heard' }).phase).toBe('speaking');
  });

  it('switches itself off when the spotter cannot start or the microphone will not open, and says why in its own field', () => {
    const spotter = step(at('ready', WAKE_ON), { type: 'watch-failed' });
    expect(spotter).toMatchObject({ phase: 'ready', problem: null, machine: { wakeFailed: 'spotter' } });
    expect(microphoneUse(spotter.machine)).toBe('none');
    expect(watches(spotter.effects)).toEqual([{ type: 'engine-watch', use: null }]);
    const mic = step(at('ready', WAKE_ON), { type: 'microphone-failed' });
    expect(mic).toMatchObject({ phase: 'ready', problem: null, machine: { wakeFailed: 'microphone' } });
    expect(microphoneUse(mic.machine)).toBe('none');
  });

  it('keeps the failure through presses that have nothing to do with it', () => {
    const failed = step(at('ready', WAKE_ON), { type: 'watch-failed' }).machine;
    const pressed = step(failed, { type: 'listen', from: 'companion' }, { type: 'cancel' }, { type: 'test' }, { type: 'test-end' }, { type: 'listen', from: 'world' }, { type: 'heard-nothing' });
    expect(pressed.machine.wakeFailed).toBe('spotter');
    expect(microphoneUse(pressed.machine)).toBe('none');
  });

  it('revives the wake word when its switch, voice or the model is turned off and on, with no stale note left', () => {
    for (const failure of [{ type: 'watch-failed' }, { type: 'microphone-failed' }] as const) {
      const failed = step(at('ready', WAKE_ON), failure).machine;
      const flipped = step(failed, { type: 'set-wake', on: false }, { type: 'set-wake', on: true });
      expect(flipped).toMatchObject({ problem: null, machine: { wakeFailed: null } });
      expect(microphoneUse(flipped.machine)).toBe('wake-word');
      const cycled = step(failed, { type: 'disable' }, { type: 'enable' }, { type: 'engine-ready' });
      expect(cycled).toMatchObject({ phase: 'ready', problem: null, machine: { wakeFailed: null } });
      expect(microphoneUse(cycled.machine)).toBe('wake-word');
      expect(watches(cycled.effects).at(-1)).toEqual({ type: 'engine-watch', use: 'wake-word' });
      expect(microphoneUse(step(failed, { type: 'wake-model', ready: true }).machine)).toBe('wake-word');
    }
  });

  it('drops the note from a press that could not open the microphone once the wake word opens it again', () => {
    const failedPress = step(at('ready', { ...WAKE_ON, wakePaused: true }), { type: 'listen', from: 'companion' }, { type: 'microphone-failed' });
    expect(failedPress.problem).toBe('microphone');
    const reopened = [step(failedPress.machine, { type: 'wake-paused', paused: false }), step(at('ready', { wakeModel: true }), { type: 'listen', from: 'world' }, { type: 'microphone-failed' }, { type: 'set-wake', on: true })];
    for (const { machine, problem } of reopened) {
      expect(microphoneUse(machine)).toBe('wake-word');
      expect(problem).toBeNull();
    }
  });

  it('keeps that note while the microphone stays closed', () => {
    const failedPress = step(at('ready', { ...WAKE_ON, wakePaused: true }), { type: 'listen', from: 'companion' }, { type: 'microphone-failed' });
    expect(step(failedPress.machine, { type: 'set-wake', on: false }, { type: 'context-paused', paused: true }).problem).toBe('microphone');
  });

  const STOPS: Event[] = [{ type: 'wake-paused', paused: true }, { type: 'set-wake', on: false }, { type: 'context-paused', paused: true }];
  const LATER: Event[][] = [[], [{ type: 'speech-start' }], [{ type: 'speech-start' }, { type: 'speech-end' }]];

  it('ends a listen it opened when it is paused or turned off or context is paused, and sends nothing heard in it', () => {
    for (const stop of STOPS)
      for (const later of LATER) {
        const heard = step(at('ready', WAKE_ON), { type: 'wake-heard' }, ...later).machine;
        const stopped = step(heard, stop);
        const what = JSON.stringify({ stop, phase: heard.phase });
        expect(stopped.phase, what).toBe('ready');
        expect(stopped.effects, what).toContainEqual({ type: 'engine-abort' });
        expect(microphoneUse(stopped.machine), what).toBe('none');
        expect(types(step(stopped.machine, { type: 'transcript', text: 'something private said on a phone call' }).effects), what).not.toContain('chat-send');
      }
  });

  it('leaves a listen the person pressed for, or one opened by speaking over her, to go on', () => {
    const pressed = step(at('ready', WAKE_ON), { type: 'listen', from: 'world' }).machine;
    const interrupted = step(speaking({ saying: true, unplayed: [0] }, { ...WAKE_ON, interrupt: true }), { type: 'barge-in' }).machine;
    for (const stop of STOPS)
      for (const listen of [pressed, interrupted]) {
        const after = step(listen, stop, { type: 'transcript', text: 'hello' });
        expect(types(after.effects), JSON.stringify(stop)).toContain('chat-send');
      }
  });

  it('ignores a spotter failure that arrives when nothing watches for the wake word', () => {
    expect(step(at('ready'), { type: 'watch-failed' })).toMatchObject({ phase: 'ready', problem: null });
    expect(step(at('listening'), { type: 'watch-failed' }).phase).toBe('listening');
  });
});

describe('the microphone test', () => {
  it('opens the microphone for a few seconds in ready, and closes it when the timer ends, she listens, or her window goes', () => {
    const start = step(at('ready'), { type: 'test' });
    expect(microphoneUse(start.machine)).toBe('test');
    expect(start.effects).toEqual([timer('test', TEST_MS)]);
    expect(step(start.machine, { type: 'test-end' })).toMatchObject({ effects: [timer('test', null)] });
    expect(microphoneUse(step(start.machine, { type: 'test-end' }).machine)).toBe('none');
    const pressed = step(start.machine, { type: 'listen', from: 'companion' });
    expect(pressed.effects).toContainEqual(timer('test', null));
    expect(pressed.machine.testing).toBe(false);
    expect(microphoneUse(step(start.machine, { type: 'window', shown: false }).machine)).toBe('none');
    expect(microphoneUse(step(start.machine, { type: 'companion-away' }).machine)).toBe('none');
    expect(microphoneUse(step(start.machine, { type: 'disable' }).machine)).toBe('none');
  });

  it('does nothing unless she is ready and shown', () => {
    for (const phase of ['off', 'needs-models', 'starting', 'listening', 'hearing', 'transcribing', 'failed'] as const) expect(step(at(phase), { type: 'test' }).machine.testing, phase).toBe(false);
    expect(step(speaking(), { type: 'test' }).phase).toBe('speaking');
    expect(step(at('ready', { shown: false }), { type: 'test' }).machine.testing).toBe(false);
  });

  it('pauses the wake word while it runs, then hands the microphone back', () => {
    const start = step(at('ready', WAKE_ON), { type: 'test' });
    expect(watches(start.effects)).toEqual([{ type: 'engine-watch', use: null }]);
    expect(watches(step(start.machine, { type: 'test-end' }).effects)).toEqual([{ type: 'engine-watch', use: 'wake-word' }]);
  });

  it('ends with the microphone note when her page cannot open it, and ignores a late end', () => {
    expect(step(step(at('ready'), { type: 'test' }).machine, { type: 'microphone-failed' })).toMatchObject({ phase: 'ready', problem: 'microphone', machine: { testing: false } });
    expect(step(at('ready'), { type: 'test-end' })).toMatchObject({ phase: 'ready', effects: [] });
  });
});

describe('the switches', () => {
  it('start off, and each only sets its own field', () => {
    const m = initialMachine(1, true);
    expect([m.interrupt, m.wake, m.wakePaused, m.contextPaused, m.wakeFailed, m.testing]).toEqual([false, false, false, false, null, false]);
    expect(step(at('off'), { type: 'set-interrupt', on: true }).machine).toMatchObject({ phase: 'off', interrupt: true, wake: false });
    expect(step(at('off'), { type: 'set-wake', on: true }).machine).toMatchObject({ phase: 'off', interrupt: false, wake: true });
  });

  it('keep their values across every phase change', () => {
    const configured = at('ready', { interrupt: true, wake: true, wakeModel: true, wakePaused: true });
    const after = step(configured, { type: 'listen', from: 'companion' }, { type: 'cancel' }).machine;
    expect(after).toMatchObject({ interrupt: true, wake: true, wakeModel: true, wakePaused: true });
  });
});
