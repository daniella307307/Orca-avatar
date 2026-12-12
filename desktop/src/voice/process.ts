import { utilityProcess } from 'electron';
import type { ProcessEvents, VoiceProcess } from './controller';

/** The speech process gets a bare environment because it needs none of ours, and above all not an API key that may sit in main's. */
export function forkVoiceProcess(modulePath: string, env: Readonly<Record<string, string | undefined>>) {
  return (events: ProcessEvents): VoiceProcess => {
    const child = utilityProcess.fork(modulePath, [], {
      serviceName: 'orca-voice',
      stdio: 'pipe',
      env: { PATH: env['PATH'] ?? '', LANG: env['LANG'] ?? 'C.UTF-8' },
    });
    child.stdout?.on('data', (data: Buffer) => console.info(`[voice] ${data.toString().trimEnd()}`));
    child.stderr?.on('data', (data: Buffer) => console.error(`[voice] ${data.toString().trimEnd()}`));
    child.on('message', (message: unknown) => events.message(message));
    child.on('exit', () => events.exit());
    return {
      send: (message) => child.postMessage(message),
      kill: () => void child.kill(),
    };
  };
}
