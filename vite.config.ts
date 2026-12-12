import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    // three.js is reached only through dynamic imports, so it ships as a lazy chunk after first paint.
    chunkSizeWarningLimit: 1300,
  },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'desktop/src/**/*.test.ts'],
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
  },
});
