import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Nest'in bağımlılık enjeksiyonu decorator metadata ister; bunu SWC üretir.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: { include: ['src/**/*.test.ts', 'test/**/*.test.ts'] },
});
