#!/usr/bin/env node
// Builds desktop/src/assistant/smoke.ts for Node and runs it: two short turns against the real Claude API,
// printing time to first text and cache reads. It BILLS the account whose credentials the SDK finds
// (ANTHROPIC_API_KEY or `ant auth login`), so it only runs when you start it.
//   npm run assistant:smoke                 build and run
//   npm run assistant:smoke -- --build-only build, check, do not run (no network)
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'node_modules/.tmp/assistant-smoke');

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
    lib: { entry: path.join(root, 'desktop/src/assistant/smoke.ts'), formats: ['es'], fileName: () => 'smoke.mjs' },
    rollupOptions: { external: [/^node:/], output: { inlineDynamicImports: true } },
  },
});

const bundle = path.join(outDir, 'smoke.mjs');
if (process.argv.includes('--build-only')) {
  console.log(`Built ${path.relative(root, bundle)}; not run.`);
  process.exit(0);
}
const run = spawnSync(process.execPath, [bundle], { stdio: 'inherit' });
process.exit(run.status ?? 1);
