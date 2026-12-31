import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** Measurements, not tests: run by hand with `pnpm measure:index`, never by `pnpm test`. */
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  define: {
    __STOWLET_E2E__: 'false',
  },
  test: {
    include: ['test/measure/**/*.measure.ts'],
    environment: 'node',
    testTimeout: 30 * 60_000,
    silent: false,
    pool: 'forks',
    execArgv: ['--expose-gc'],
    disableConsoleIntercept: true,
  },
});
