// Bundles the main process (ESM) and the preload (CommonJS) into desktop/out with Vite's library mode.
// `tsc -b` type-checks them; this step only produces the files Electron runs.
import { build } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const external = ['electron', /^node:/];

// The speech addon is a native module: it stays a file in node_modules, found at run time from beside the bundle.
const bundle = (entry, format, fileName, extra = []) =>
  build({
    configFile: false,
    logLevel: 'warn',
    // Both run in Node, not a browser: resolve packages to their Node builds. Without this, Vite's
    // browser defaults swap the Anthropic SDK's Node built-ins (fs, crypto...) for stubs that throw.
    resolve: { conditions: ['node', 'import', 'module', 'default'], mainFields: ['module', 'main'] },
    build: {
      outDir: path.join(here, 'out'),
      emptyOutDir: false,
      copyPublicDir: false,
      target: 'node24',
      minify: false,
      sourcemap: false,
      lib: { entry: path.join(here, 'src', entry), formats: [format], fileName: () => fileName },
      // One file each, as Electron loads them; the SDK's lazy imports are inlined.
      rollupOptions: { external: [...external, ...extra], output: { inlineDynamicImports: true } },
    },
  });

await bundle('main.ts', 'es', 'main.js');
await bundle('preload.ts', 'cjs', 'preload.cjs');
await bundle('voice/worker.ts', 'es', 'voice.js', ['sherpa-onnx-node']);
