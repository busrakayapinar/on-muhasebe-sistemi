import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Gerçek PostgreSQL ve Redis ister: `pnpm test:integration` (kök klasörden).
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['test/integration/**/*.test.ts'],
    setupFiles: ['test/integration/setup-env.ts'],
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
