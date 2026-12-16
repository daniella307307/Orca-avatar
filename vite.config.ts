import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const page = (file: string) => fileURLToPath(new URL(file, import.meta.url));

export default defineConfig({
  plugins: [react()],
  build: {
    // three.js is reached only through dynamic imports, so it ships as a lazy chunk after first paint.
    chunkSizeWarningLimit: 1300,
    rollupOptions: {
      // The desktop companion window loads its own small page; the web app never links to it.
      input: { main: page('./index.html'), companion: page('./companion.html') },
    },
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'desktop/src/**/*.test.ts', 'extensions/**/*.test.js'],
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
  },
});
