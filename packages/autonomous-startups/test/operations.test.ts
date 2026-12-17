import { describe, expect, it } from 'vitest'
import type { OperatingModel } from 'business-as-code'
import { bindStartupOperations, defineStartup, type Offer } from '../src/index.js'

const model = {
  id: 'support',
  version: '1',
  parts: {
    resolve: { kind: 'capability', checks: ['resolution'] },
    desk: { kind: 'offer', checks: ['price'], requires: ['resolve'] },
  },
} as const satisfies OperatingModel
const binding = {
  tenant: 'seller',
  environment: 'test',
  release: 'build-1',
  playbook: 'internal@1',
  offers: { desk: 'Help' },
} as const
function start(...offers: Offer[]) {
  return defineStartup({ name: 'Seller', business: { name: 'Seller' }, offers })
}
const help = { name: 'Help', version: '1', endpoints: [] }

describe('binding operating requirements to a startup', () => {
  it('snapshots the model, offer and endpoint terms without retaining implementation code', () => {
    const pricing = { model: 'per-use', pricePerUnit: 0.99, currency: 'USD' } as const
    const service: Offer = {
      ...help,
      pricing: { ...pricing },
      endpoints: [
        {
          name: 'confirm',
          method: 'POST',
          path: '/confirm',
          handler: () => true,
          requiresAuth: true,
          pricing: { ...pricing },
        },
      ],
    }
    const input = { ...model, version: '1' }
    const startup = start(service)
    const subject = bindStartupOperations(startup, input, binding)
    input.version = '2'
    service.version = '2'
    service.pricing!.pricePerUnit = 4
    service.endpoints[0]!.pricing!.pricePerUnit = 5
    expect(subject).toEqual({
      ...binding,
      model,
      startup: startup.startup.$id,
      state: 'idea',
      offers: {
        desk: {
          name: 'Help',
          version: '1',
          status: null,
          pricing,
          endpoints: [
            { name: 'confirm', method: 'POST', path: '/confirm', requiresAuth: true, pricing },
          ],
        },
      },
    })
    expect(JSON.parse(JSON.stringify(subject))).toEqual(subject)
  })

  it.each(['tenant', 'playbook', 'release'])('requires an explicit %s', (field) => {
    expect(() => bindStartupOperations(start(help), model, { ...binding, [field]: ' ' })).toThrow(
      field
    )
  })

  it('does not allow a test fixture to claim live coverage', () => {
    expect(() =>
      bindStartupOperations(start(help), model, { ...binding, environment: 'live' })
    ).toThrow(/Live/)
  })

  it('cannot omit a service or cover the same service twice', () => {
    const startup = start(help, { ...help, name: 'Other' })
    const extended: OperatingModel = {
      ...model,
      parts: { ...model.parts, second: { ...model.parts.desk, checks: ['second-price'] } },
    }
    expect(() => bindStartupOperations(startup, model, binding)).toThrow(/coverage/)
    expect(() =>
      bindStartupOperations(startup, extended, {
        ...binding,
        offers: { desk: 'Help', second: 'Help' },
      })
    ).toThrow(/repeated/)
    expect(() => bindStartupOperations(start(help, help), extended, binding)).toThrow(/Duplicate/)
    expect(() =>
      bindStartupOperations(startup, extended, {
        ...binding,
        offers: { desk: 'Help', second: 'Other' },
      })
    ).not.toThrow()
  })
})
