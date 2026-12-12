import type { VoiceDownloadFailure, VoicePhase, VoiceProblem, VoiceStatus } from '../platform/contract';

export function voiceBubble({ phase, problem }: Pick<VoiceStatus, 'phase' | 'problem'>): string | null {
  if (phase === 'listening' || phase === 'hearing') return 'Listening…';
  if (phase === 'transcribing') return '…';
  switch (problem) {
    case 'not-heard':
      return 'I didn’t catch that.';
    case 'busy':
      return 'I’m still answering.';
    case 'microphone':
      return 'I can’t open the microphone.';
    case 'engine':
      return 'I couldn’t turn that into words. Try again.';
    case 'too-long':
      return 'That was too long for one message.';
    default:
      return null;
  }
}

export type MicAction = 'listen' | 'finish' | 'setup' | null;
export const micButton = (phase: VoicePhase, name: string): { readonly label: string; readonly action: MicAction } | null => {
  switch (phase) {
    case 'off':
      return null;
    case 'needs-models':
      return { label: 'Set up voice', action: 'setup' };
    case 'starting':
      return { label: 'Voice is starting', action: null };
    case 'ready':
      return { label: `Talk to ${name}`, action: 'listen' };
    case 'listening':
    case 'hearing':
      return { label: `Done talking, send it to ${name}`, action: 'finish' };
    case 'transcribing':
      return { label: 'Working out what you said', action: null };
    case 'speaking':
      return { label: `Stop ${name} and talk`, action: 'listen' };
    case 'failed':
      return { label: 'Voice stopped working. Open voice settings', action: 'setup' };
  }
};

export const cancelButton = (phase: VoicePhase): { readonly label: string; readonly kind: 'cancel' | 'stop' } | null => {
  switch (phase) {
    case 'listening':
    case 'hearing':
    case 'transcribing':
      return { label: 'Cancel, send nothing', kind: 'cancel' };
    case 'speaking':
      return { label: 'Stop talking', kind: 'stop' };
    default:
      return null;
  }
};

export const PHASE_LINES: Readonly<Record<VoicePhase, string>> = {
  off: 'Voice is off.',
  'needs-models': 'Voice is on and waiting for its speech models. Download them above.',
  starting: 'Starting her speech engine…',
  ready: 'Ready. Press her microphone button to talk.',
  listening: 'Listening…',
  hearing: 'Listening…',
  transcribing: 'Working out what you said…',
  speaking: 'She is answering.',
  failed: 'Voice stopped working.',
};

export const PROBLEM_NOTES: Readonly<Record<VoiceProblem, string>> = {
  microphone: 'ORCA could not open the microphone. Check that one is connected and not turned off in the system settings.',
  download: 'A download did not finish. Nothing partial was kept.',
  models: 'Her speech models could not be loaded. Downloading them again may help.',
  process: 'Her speech engine stopped unexpectedly.',
  'not-heard': 'She did not hear anything.',
  busy: 'She was still answering a message.',
  engine: 'Her speech engine could not turn what you said into text. Try again.',
  'too-long': 'What you said was too long to send as one message. Say it in shorter parts.',
};

export const DOWNLOAD_FAILURES: Readonly<Record<VoiceDownloadFailure, string>> = {
  network: 'The server could not be reached. Check the connection and try again.',
  checksum: 'The file did not match its checksum, so ORCA deleted it.',
  unpack: 'The download could not be unpacked into the files the model needs, so ORCA deleted it.',
  disk: 'The file could not be written. Check the free disk space.',
};

export const megabytes = (bytes: number): string => `${bytes < 10_000_000 ? (bytes / 1e6).toFixed(1) : Math.round(bytes / 1e6)} MB`;
