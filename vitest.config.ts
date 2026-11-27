import path from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    environment: 'node',
    exclude: ['src/tests/e2e/**'],
    globals: true,
    include: ['src/tests/**/*.test.ts'],
    pool: 'threads', // the default forks pool times out terminating workers under Bun
    setupFiles: ['./src/tests/vitest-setup.ts'],
  },
})
