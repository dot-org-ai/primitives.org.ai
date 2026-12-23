import { defineConfig } from 'vitest/config'

// In Node, because the clock of the Workers runtime stands still while code runs
export default defineConfig({
  test: {
    testTimeout: 60_000,
    include: ['test/benchmark.test.ts', 'test/long-definitions.test.ts'],
  },
})
