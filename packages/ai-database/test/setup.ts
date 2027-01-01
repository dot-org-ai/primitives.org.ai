import { afterEach } from 'vitest'

/** Clears the store of each test, or setProvider() warns about a second one in the next */
afterEach(async () => {
  // Not at the top, where it would load the modules before a test file can mock them
  const { setProvider } = await import('../src/schema/provider.js')
  setProvider(null)
})
