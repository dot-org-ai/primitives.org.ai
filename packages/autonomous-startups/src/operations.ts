import type { OperatingModel } from 'business-as-code'
import type { LifecycleState } from './lifecycle.js'
import type { AutonomousStartup } from './startup.js'
import { validateStartup } from './validate.js'

/** Trusted host inputs. Release and playbook identify immutable revisions. */
export interface StartupBinding {
  readonly tenant: string
  readonly environment: 'test' | 'live'
  readonly release: string
  readonly playbook: string
  /** Operating model offer ID → service name in the startup's offers register. */
  readonly offers: Readonly<Record<string, string>>
}

function label(value: string, field: string) {
  if (typeof value !== 'string' || !value || value.trim() !== value) throw Error('Invalid ' + field)
  return value
}

/**
 * Bind a reviewed operating model to a specific startup. This describes the
 * subject of a verification run. It grants no authority to run or sell.
 * The release must cover implementation code and configuration, including
 * anything outside the terms projected here.
 */
export function bindStartupOperations(
  startup: AutonomousStartup<LifecycleState>,
  model: OperatingModel,
  binding: StartupBinding
) {
  if (!validateStartup(startup).valid || startup.state === 'dissolved')
    throw Error('Invalid startup for verification')
  const { environment, offers } = binding
  if (environment !== 'test' && environment !== 'live') throw Error('Invalid environment')
  if (environment === 'live' && startup.state !== 'sellable' && startup.state !== 'running')
    throw Error('Live verification requires a sellable or running startup')

  const services = new Map(startup.composition.offers.map((s) => [s.name, s]))
  if (services.size !== startup.composition.offers.length) throw Error('Duplicate offer name')
  const required = Object.keys(model.parts).filter((id) => model.parts[id]!.kind === 'offer')
  if (
    !offers ||
    typeof offers !== 'object' ||
    Array.isArray(offers) ||
    Object.keys(offers).length !== required.length ||
    services.size !== required.length
  )
    throw Error('Offer coverage mismatch')

  const terms = required.map((id) => {
    const name = Object.hasOwn(offers, id) && offers[id]
    const service = name && services.get(name)
    if (!service) throw Error('Unbound or repeated offer ' + id)
    services.delete(service.name)
    return [
      id,
      {
        name: label(service.name, 'offer name'),
        version: label(service.version, 'offer version'),
        status: service.status ?? null,
        pricing: service.pricing ?? null,
        endpoints: service.endpoints.map((endpoint) => ({
          name: endpoint.name,
          method: endpoint.method ?? null,
          path: endpoint.path ?? null,
          requiresAuth: endpoint.requiresAuth ?? null,
          pricing: endpoint.pricing ?? null,
        })),
      },
    ] as const
  })

  return structuredClone({
    model,
    startup: label(startup.startup.$id, 'startup ID'),
    state: startup.state,
    tenant: label(binding.tenant, 'tenant'),
    environment,
    release: label(binding.release, 'release'),
    playbook: label(binding.playbook, 'playbook'),
    offers: Object.fromEntries(terms),
  })
}

export type StartupSubject = ReturnType<typeof bindStartupOperations>
