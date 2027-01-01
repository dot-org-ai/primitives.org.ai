import type { ServiceClient } from './types.js'

/** A service binding must provide at least one client operation. */
type ServicePort = {
  [K in keyof ServiceClient]: Pick<ServiceClient, K> & Partial<ServiceClient>
}[keyof ServiceClient]

/**
 * Expose exactly the supplied port, retaining its receiver and result types.
 * Pass a narrow port when callers should only see selected service operations.
 */
export function serviceContext<Port extends ServicePort>(service: Port) {
  return { id: 'services-as-software', members: { service } } as const
}
