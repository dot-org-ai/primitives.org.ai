import type { SandboxEnv } from './types.js'

/** A binding is an object, unlike a variable of the host Worker that only has its name */
const binding = <T>(value: T | undefined): T | undefined =>
  typeof value === 'object' || typeof value === 'function' ? value ?? undefined : undefined

/** The bindings of a host env, also by their names of version 2.4: `LOADER` and `TEST` */
export function hostBindings(env: SandboxEnv | undefined): Pick<SandboxEnv, 'loader' | 'test'> {
  const loader = env?.loader ?? binding(env?.LOADER)
  const test = env?.test ?? binding(env?.TEST)
  return { ...(loader && { loader }), ...(test && { test }) }
}
