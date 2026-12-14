import type { VoicePhase } from '../../platform/contract';
import { conversationMode } from './conversation';

const PHASES: readonly VoicePhase[] = ['off', 'needs-models', 'starting', 'ready', 'listening', 'hearing', 'transcribing', 'speaking', 'failed'];
const voice = (phase: VoicePhase, saying = false) => ({ phase, saying });

describe('how she takes part in the conversation', () => {
  it.each([
    ['no voice and no turn', null, false, null],
    ['voice ready, no turn', voice('ready'), false, null],
    ['listening', voice('listening'), false, 'listening'],
    ['hearing you', voice('hearing'), false, 'listening'],
    ['transcribing what you said', voice('transcribing'), false, 'thinking'],
    ['a typed turn running with voice off', voice('off'), true, 'thinking'],
    ['a typed turn running with no voice link at all', null, true, 'thinking'],
    ['a spoken turn before her first sentence', voice('speaking'), true, 'thinking'],
    ['saying her reply', voice('speaking', true), true, 'talking'],
    ['saying her last sentence after the turn settled', voice('speaking', true), false, 'talking'],
    ['a reply with nothing left to say', voice('speaking'), false, null],
    ['listening again while the old turn is still winding down', voice('listening'), true, 'listening'],
  ] as const)('%s', (_name, status, turnRunning, expected) => {
    expect(conversationMode({ voice: status, turnRunning })).toBe(expected);
  });

  it('talks only when her voice is saying, whatever else is going on', () => {
    for (const phase of PHASES) for (const turnRunning of [false, true]) {
      expect(conversationMode({ voice: voice(phase, true), turnRunning })).toBe('talking');
      expect(conversationMode({ voice: voice(phase, false), turnRunning })).not.toBe('talking');
    }
  });

  it('listens in the two listening phases and nowhere else', () => {
    for (const phase of PHASES) {
      const listens = conversationMode({ voice: voice(phase), turnRunning: false }) === 'listening';
      expect(listens, phase).toBe(phase === 'listening' || phase === 'hearing');
    }
  });
});
