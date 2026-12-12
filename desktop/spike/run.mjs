#!/usr/bin/env node
// Launches the spike under Electron with the right Chromium flags.
//   node desktop/spike/run.mjs <task> [--x11|--wayland|--auto] [--sandbox] [--portal] [-- extra electron args]
// Default is --no-sandbox because this machine blocks Electron's sandbox (ADR 0001, measure 7).
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const argv = process.argv.slice(2);
const taskIdx = argv.findIndex((a) => !a.startsWith('--'));
const task = taskIdx >= 0 ? argv.splice(taskIdx, 1)[0] : 'render';
const flags = [];
const extra = [];
for (const a of argv) {
  if (a === '--x11') flags.push('--ozone-platform=x11');
  else if (a === '--wayland') flags.push('--ozone-platform=wayland');
  else if (a === '--auto') flags.push('--ozone-platform-hint=auto');
  else if (a === '--portal') flags.push('--enable-features=GlobalShortcutsPortal');
  else if (a === '--uncapped') flags.push('--disable-frame-rate-limit', '--disable-gpu-vsync')
  else if (a === '--sandbox') flags.push('--keep-sandbox');
  else extra.push(a);
}
const sandbox = flags.includes('--keep-sandbox');
const electronArgs = [path.join(here, 'main.mjs'), ...(sandbox ? [] : ['--no-sandbox']), ...flags.filter((f) => f !== '--keep-sandbox'), `--task=${task}`, ...extra];

if (!existsSync(path.join(root, 'dist/index.html'))) {
  console.error('dist/ missing: run `npm run build` first');
  process.exit(2);
}
const electron = createRequire(import.meta.url)(path.join(root, 'node_modules/electron'));
const child = spawn(electron, electronArgs, { stdio: 'inherit', cwd: root });
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill('SIGTERM'));
child.on('exit', (code, sig) => process.exit(code ?? (sig ? 1 : 0)));
