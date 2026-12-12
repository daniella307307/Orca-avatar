// Bundles the main process (ESM) and the preload (CommonJS) into desktop/out with Vite's library mode.
// `tsc -b` type-checks them; this step only produces the files Electron runs.
import { build } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const external = ['electron', /^node:/];

const bundle = (entry, format, fileName) =>
  build({
    configFile: false,
    logLevel: 'warn',
    build: {
      outDir: path.join(here, 'out'),
      emptyOutDir: false,
      copyPublicDir: false,
      target: 'node24',
      minify: false,
      sourcemap: false,
      lib: { entry: path.join(here, 'src', entry), formats: [format], fileName: () => fileName },
      rollupOptions: { external },
    },
  });

await bundle('main.ts', 'es', 'main.js');
await bundle('preload.ts', 'cjs', 'preload.cjs');
