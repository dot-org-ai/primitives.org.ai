declare const process: { env?: Record<string, string | undefined> } | undefined

/**
 * Read an environment variable in Node.js or Workers.
 *
 * Some bundlers replace the literal `process.env` with an object fixed at build time, so the
 * runtime environment is read through `globalThis` as well.
 */
export function getEnv(key: string): string | undefined {
  const runtime = (globalThis as { process?: typeof process }).process?.env?.[key]
  if (runtime) return runtime
  return typeof process !== 'undefined' ? process?.env?.[key] : undefined
}
