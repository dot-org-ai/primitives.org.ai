import franchise from './franchise.spec.mjs'
import score from './score.spec.mjs'
import { registerHooks } from 'node:module'
import { edgeFor } from './src/lifecycle.ts'
import { validateStartup } from './src/validate.ts'
import { bindStartupOperations } from './src/operations.ts'
import { defineOperations } from '../business-as-code/src/operations.ts'

// Resolve the real noun definition from source even on a clean checkout without a types build.
const startupURL = new URL('./src/startup.ts', import.meta.url).href
const hook = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@org.ai/types' && context.parentURL === startupURL)
      return next(new URL('../types/src/index.ts', import.meta.url).href, context)
    return next(specifier, context)
  },
})
const { defineStartup, advance, rename, pivot, dissolve } = await import('./src/index.ts').finally(
  () => hook.deregister()
)

const stages = ['idea', 'named', 'sited', 'sellable', 'running']
const approvals = ['growth', 'product', 'money', 'delivery']

export default [
  ...franchise,
  ...score,
  {
    id: 'offer-coverage',
    given:
      'a startup has an approved operating model with a required capability and a priced offer',
    when: 'the host binds an offer in Test or Live at a particular stage',
    then: 'each offer must be covered exactly once, with concrete terms and a live business ready to sell in Live',
    domains: {
      environment: ['test', 'live'],
      stage: ['idea', 'sellable', 'dissolved'],
      offer: ['bound', 'missing', 'duplicate', 'extra', 'unknown'],
    },
    model({ environment, stage, offer }) {
      const ready = stage === 'sellable' || (stage === 'idea' && environment === 'test')
      return ready && offer === 'bound' ? ['A', '1', 25] : null
    },
    observe({ environment, stage, offer }) {
      const model = defineOperations({
        id: 'delivery',
        version: '1',
        parts: {
          deliver: { kind: 'capability', checks: ['received'] },
          plan: { kind: 'offer', checks: ['charged'], requires: ['deliver'] },
        },
      })
      const service = {
        name: 'A',
        version: '1',
        pricing: { model: 'fixed', basePrice: 25 },
        endpoints: [],
      }
      const offers = offer === 'missing' ? [] : [service]
      if (offer === 'extra' || offer === 'duplicate')
        offers.push({ ...service, name: offer === 'extra' ? 'B' : 'A' })
      let startup = defineStartup({ name: 'Ship', business: { name: 'Ship' }, offers })
      if (stage === 'sellable') for (let i = 0; i < 3; i++) startup = advance(startup, {})
      if (stage === 'dissolved') startup = dissolve(startup, {})
      try {
        const { plan } = bindStartupOperations(startup, model, {
          tenant: 'one',
          environment,
          playbook: 'delivery-v1',
          release: 'r1',
          offers: { plan: offer === 'unknown' ? 'B' : 'A' },
        }).offers
        return [plan.name, plan.version, plan.pricing.basePrice]
      } catch (error) {
        if (
          !/^(Invalid startup|Live verification|Duplicate offer|Offer coverage|Unbound or repeated offer)/.test(
            error.message
          )
        )
          throw error
        return null
      }
    },
  },
  {
    id: 'startup-continuity',
    given: 'a business holds a stable identity and a founder across authorized changes',
    when: 'it renames, pivots or dissolves after one or more stages of development',
    then: 'identity survives every change and each pivot records the former name and stage in order',
    domains: {
      reached: ['named', 'sited', 'sellable', 'running'],
      change: ['rename', 'dissolve', 'pivot', 'rename-pivot', 'pivot-rename-pivot'],
    },
    model({ reached, change }) {
      const lineage = {
        rename: [],
        dissolve: [],
        pivot: [[0, 'Original', reached]],
        'rename-pivot': [[0, 'Revised', reached]],
        'pivot-rename-pivot': [
          [0, 'Original', reached],
          [1, 'Revised', 'named'],
        ],
      }[change]
      const maturity = {
        named: 'idea',
        sited: 'building',
        sellable: 'building',
        running: 'scaling',
      }
      const name = change.includes('rename') ? 'Revised' : 'Original'
      return {
        retained: true,
        name,
        projectedName: name,
        state: lineage.length ? 'idea' : change === 'dissolve' ? 'dissolved' : reached,
        maturity: lineage.length ? 'idea' : maturity[reached],
        lineage,
        original: ['Original', 'idea', 0],
      }
    },
    async observe({ reached, change }) {
      // Passed tokens are compile-time only. This property starts after authorization.
      const principal = { id: 'founder' }
      const home = 'https://enterprise.example.test/'
      const original = defineStartup({
        name: 'Original',
        homepage: home,
        principal,
        business: { name: 'Enterprise' },
        products: [{ id: 'records', type: 'api' }],
        workforce: [{ type: 'agent' }],
      })
      let startup = original
      for (let step = 0; step < stages.indexOf(reached); step++) startup = advance(startup, {})
      for (const action of change.split('-')) {
        if (action === 'rename') startup = rename(startup, 'Revised', {})
        if (action === 'dissolve') startup = dissolve(startup, {})
        if (action === 'pivot') {
          if (startup.state === 'idea') startup = advance(startup, {})
          startup = pivot(startup, {})
        }
      }
      return {
        retained:
          startup.startup.$id === home &&
          startup.principal === principal &&
          startup.composition.products[0].id === 'records' &&
          startup.lineage.every((entry) => entry.$id === home),
        name: startup.name,
        projectedName: startup.startup.name,
        state: startup.state,
        maturity: startup.startup.stage,
        lineage: startup.lineage.map(({ pivotIndex, name, state }) => [pivotIndex, name, state]),
        original: [original.name, original.state, original.lineage.length],
      }
    },
  },
  {
    id: 'launch-readiness',
    given: 'a founder can sell a product, a service, both or neither',
    when: 'the studio checks the business and staffing at each lifecycle stage',
    then: 'commercial gates start at sellable, labor is required at running and dissolution drops both gates',
    domains: {
      state: [...stages, 'dissolved'],
      business: [true, false],
      supply: ['none', 'service', 'api', 'both'],
      labor: ['vacant', 'agent', 'human', 'invalid'],
    },
    model({ state, business, supply, labor }) {
      const errors = []
      if (!business) errors.push('business.missing')
      if (labor === 'invalid') errors.push('worker.type.invalid')
      if (['sellable', 'running'].includes(state) && supply === 'none')
        errors.push('sellable.nothing-to-sell')
      if (state === 'running' && labor === 'vacant') errors.push('running.no-workforce')
      const warn = labor === 'vacant' && ['idea', 'named', 'sited', 'sellable'].includes(state)
      return {
        valid: errors.length === 0,
        errors: errors.sort(),
        warnings: warn ? ['workforce.empty'] : [],
      }
    },
    async observe({ state, business, supply, labor }) {
      const { valid, issues } = validateStartup({
        name: 'Enterprise',
        state,
        composition: {
          business: business ? { name: 'Enterprise' } : null,
          offers: ['service', 'both'].includes(supply) ? [{ name: 'Review' }] : [],
          products: ['api', 'both'].includes(supply) ? [{ id: 'records', type: 'api' }] : [],
          workforce: labor === 'vacant' ? [] : [{ id: 'editor', type: labor }],
          tools: [{ id: 'lookup' }],
        },
      })
      const codes = (level) =>
        issues
          .filter((issue) => issue.severity === level)
          .map((issue) => issue.code)
          .sort()
      return { valid, errors: codes('error'), warnings: codes('warning') }
    },
  },
  {
    id: 'startup-lifecycle',
    given: 'a startup at any stage including dissolution',
    when: 'a founder proposes a lifecycle change',
    then: 'each legal change names its destination and authority and only pivots carry lineage',
    domains: {
      from: [...stages, 'dissolved'],
      change: ['advance', 'revert', 'pivot', 'rename', 'dissolve'],
    },
    model: ({ from, change }) => {
      const position = stages.indexOf(from)
      if (position < 0) return null
      if (change === 'dissolve') return ['dissolved', 'legal', false]
      if (change === 'rename') return [from, 'schema', false]
      if (change === 'pivot') return position === 0 ? null : ['idea', 'growth', true]
      const target = position + (change === 'advance' ? 1 : -1)
      if (!stages[target]) return null
      return [stages[target], approvals[Math.min(position, target)], false]
    },
    observe: async ({ from, change }) => {
      const edge = edgeFor(change, from)
      return edge ? [edge.to, edge.domain, edge.carriesLineage] : null
    },
  },
]
