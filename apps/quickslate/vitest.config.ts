import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    environment: 'node',
    testTimeout: 30_000,
    hookTimeout: 30_000,
    coverage: {
      provider: 'v8',
      include: ['src/server/**/*.ts', 'src/shared/**/*.ts', 'src/features/sync/**/*.ts'],
      reporter: ['text'],
      thresholds: {
        'src/server/**/*.ts': { statements: 85 },
        'src/shared/**/*.ts': { statements: 95 },
        'src/features/sync/**/*.ts': { statements: 75 },
      },
    },
  },
});
