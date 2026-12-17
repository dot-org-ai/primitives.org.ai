import { validateOptions, ValidationError } from './src/validation.ts'

export default [
  {
    id: 'sandbox-facet-binding',
    given: 'a Counter facet and an existing STORE binding',
    when: 'an evaluation requests a Durable Object facet',
    then: 'it needs a sandbox identity and a free binding outside the reserved names',
    domains: {
      sandboxId: [null, '', 'orders'],
      binding: ['COUNTER', 'STORE', 'TEST', '__ai_evaluate_sandbox_host__'],
    },
    model: ({ sandboxId, binding }) =>
      Boolean(sandboxId) && !['TEST', '__ai_evaluate_sandbox_host__', 'STORE'].includes(binding),
    observe: async ({ sandboxId, binding }) => {
      try {
        validateOptions({
          sandboxId,
          module: 'export class Counter {}',
          facet: { class: 'Counter', binding },
          env: { STORE: 'occupied' },
        })
        return true
      } catch (error) {
        if (!(error instanceof ValidationError)) throw error
        return false
      }
    },
  },
]
