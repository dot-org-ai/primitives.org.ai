import { defineConfig } from 'vitest/config'

// The other tests run in workerd, which cannot start a bundler
export default defineConfig({
  test: { include: ['test/bundle/*.test.ts'], testTimeout: 60_000 },
})
