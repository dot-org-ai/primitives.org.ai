import { defineConfig, mergeConfig } from 'vitest/config'
import stateMachine from './vitest.sm-workers.config.js'

/**
 * The state machine tests and a few more, in objects without SQLite, as `new_classes` gives them in production. Local
 * development keeps even those in SQLite, with its larger values. Only objects that are not written
 * to disk have the real key-value storage of workerd, with its limit of 128 KiB.
 */
export default mergeConfig(
  stateMachine,
  defineConfig({
    test: {
      poolOptions: { workers: { miniflare: { unsafeEphemeralDurableObjects: true } } },
      include: ['test/worker/key-value-storage.test.ts'],
    },
  } as never)
)
