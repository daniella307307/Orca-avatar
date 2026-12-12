#!/usr/bin/env node
// @ts-check
//   npm run voice:bench -- --models <dir>   <dir> holds one folder per model, as ORCA's voice store does
//   npm run voice:bench -- --dry-run        runs the harness against the scripted engine; no models needed
// Options: --runs <n> (default 3), --out <file> (default voice-bench.json, in the current folder).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'node_modules/.tmp/voice-bench');

await build({
  configFile: false,
  logLevel: 'warn',
  resolve: { conditions: ['node', 'import', 'module', 'default'], mainFields: ['module', 'main'] },
  build: {
    outDir,
    emptyOutDir: true,
    copyPublicDir: false,
    target: 'node22',
    minify: false,
    lib: { entry: path.join(root, 'desktop/src/voice/bench.ts'), formats: ['es'], fileName: () => 'bench.mjs' },
    // The addon stays a file in node_modules and is found from there, as in the speech process.
    rollupOptions: { external: [/^node:/, 'sherpa-onnx-node'], output: { inlineDynamicImports: true } },
  },
});

mkdirSync(outDir, { recursive: true });
const runner = path.join(outDir, 'run.mjs');
writeFileSync(runner, "import { main } from './bench.mjs';\nprocess.exitCode = await main(process.argv.slice(2));\n");

const electron = path.join(root, 'node_modules/electron/dist/electron');
/** @type {string} */
let command = electron;
if (!existsSync(electron)) {
  console.warn('Electron is not installed here, so this runs on plain Node. The numbers will differ from the app’s.');
  command = process.execPath;
}
const result = spawnSync(command, [runner, ...process.argv.slice(2)], { stdio: 'inherit', cwd: process.cwd(), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
process.exit(result.status ?? 1);
