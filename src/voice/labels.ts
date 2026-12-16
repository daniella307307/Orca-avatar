import type { MicrophoneUse, VoiceDownloadFailure, VoicePhase, VoiceProblem, VoiceStatus, VoiceUnsaved, WakeFailure } from '../platform/contract';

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

export type OpenFor = Exclude<MicrophoneUse, 'none' | 'utterance'> | 'woken' | 'interrupted';

export const MICROPHONE_OPEN: Readonly<Record<OpenFor, { readonly short: string; readonly long: string }>> = {
  'wake-word': {
    short: 'Microphone open, waiting for “Hey Orca”',
    long: 'The microphone is open and a small keyword model on this computer is waiting for “Hey Orca”. Nothing is recorded, transcribed or sent until it hears the phrase.',
  },
  interrupt: {
    short: 'Microphone open so you can interrupt her',
    long: 'The microphone is open while she talks, so speaking over her stops her. Nothing is recorded: only the last moment, under a second, is held in memory, and nothing is transcribed or sent unless you interrupt her.',
  },
  test: {
    short: 'Microphone open for a test',
    long: 'The microphone is open for a few seconds so you can see its level. Nothing is kept and nothing is sent.',
  },
  woken: {
    short: 'Listening because you said “Hey Orca”',
    long: 'The wake word heard “Hey Orca”, so she is listening as if you had pressed her button. What you say is turned into text on this computer and sent to Claude, or OpenRouter if you chose it. Cancel, or pause the wake word, to stop and send nothing.',
  },
  interrupted: {
    short: 'Listening because you spoke over her',
    long: 'You spoke while she was talking, so she stopped and is listening, starting with the words that interrupted her. What you say is turned into text on this computer and sent to Claude, or OpenRouter if you chose it. Cancel to stop and send nothing.',
  },
};

function openFor({ microphone, startedBy }: Pick<VoiceStatus, 'microphone' | 'startedBy'>): OpenFor | null {
  switch (microphone) {
    case 'none':
      return null;
    case 'utterance':
      return startedBy === 'wake-word' ? 'woken' : startedBy === 'interrupt' ? 'interrupted' : null;
    default:
      return microphone;
  }
}

export const openMicrophone = (status: Pick<VoiceStatus, 'microphone' | 'startedBy'>): { readonly use: OpenFor; readonly short: string; readonly long: string } | null => {
  const use = openFor(status);
  return use && { use, ...MICROPHONE_OPEN[use] };
};

export const trayTooltip = (status: Pick<VoiceStatus, 'microphone' | 'startedBy'>): string => {
  const open = openMicrophone(status);
  return open ? `ORCA: ${open.short}` : 'ORCA';
};

const switchChange = (name: string, title: string, on: boolean) => {
  const now = on ? 'on' : 'off';
  return { long: `ORCA could not save turning ${name} ${now}, so it is ${now} only until ORCA quits. After a restart it is ${on ? 'off' : 'on'} again.`, short: `${title} ${now} only until ORCA quits` };
};

export function unsavedChange(setting: keyof VoiceUnsaved, status: Pick<VoiceStatus, 'interrupt' | 'wake' | 'unsaved'>): { readonly long: string; readonly short: string } | null {
  if (!status.unsaved[setting]) return null;
  switch (setting) {
    case 'interrupt':
      return switchChange('interrupting', 'Interrupting', status.interrupt);
    case 'wake':
      return switchChange('the wake word', 'Wake word', status.wake.on);
    case 'wakePaused':
      return status.wake.paused
        ? { long: 'ORCA could not save the pause, so it lasts only until ORCA quits. After a restart the wake word is no longer paused.', short: 'Wake word pause lasts only until ORCA quits' }
        : { long: 'ORCA could not save the resume, so it lasts only until ORCA quits. After a restart the wake word is paused again.', short: 'Wake word resumed only until ORCA quits' };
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

export const WAKE_FAILURES: Readonly<Record<WakeFailure, string>> = {
  spotter: 'The wake word could not start, so the microphone is closed for it. Turn the wake word off and on, or voice off and on, to try again.',
  microphone: 'ORCA could not open the microphone for the wake word, so it is closed for it. Check that a microphone is connected and not turned off in the system settings, then turn the wake word off and on.',
};

export const DOWNLOAD_FAILURES: Readonly<Record<VoiceDownloadFailure, string>> = {
  network: 'The server could not be reached. Check the connection and try again.',
  checksum: 'The file did not match its checksum, so ORCA deleted it.',
  unpack: 'The download could not be unpacked into the files the model needs, so ORCA deleted it.',
  disk: 'The file could not be written. Check the free disk space.',
};

export const megabytes = (bytes: number): string => `${bytes < 10_000_000 ? (bytes / 1e6).toFixed(1) : Math.round(bytes / 1e6)} MB`;
