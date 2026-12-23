import { defineConfig } from 'vitest/config'

/** Tests that need the processor time, which workerd does not tell */
export const nodeTests = ['test/long-pages.test.ts']

export default defineConfig({ test: { include: nodeTests, testTimeout: 120_000 } })
