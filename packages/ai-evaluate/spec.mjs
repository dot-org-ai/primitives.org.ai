import { validateOptions, ValidationError } from './src/validation.ts'
import { createOutboundGateway, outboundPolicy } from './src/outbound.ts'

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
  {
    id: 'sandbox-outbound-authority',
    given: 'a sandbox with an outbound policy and a host interceptor that reads a receipt',
    when: 'the sandbox submits the receipt to a requested host',
    then: 'only an allowed request declined by the interceptor reaches upstream with its body intact',
    domains: {
      access: [false, true, ['api.shop.test'], ['*.shop.test']],
      host: ['api.shop.test', 'eu.shop.test', 'shop.test.attacker.test', 'other-shop.test'],
      intercepted: [false, true],
    },
    model: ({ access, host, intercepted }) => {
      const allowed =
        access === true ||
        (access !== false &&
          (access[0] === 'api.shop.test'
            ? host === 'api.shop.test'
            : ['api.shop.test', 'eu.shop.test'].includes(host)))
      const forwarded = !intercepted && allowed
      return {
        seen: 'receipt',
        upstream: forwarded ? [[host, 'receipt']] : [],
        result: intercepted ? 'local' : forwarded ? 'sent' : 'blocked',
      }
    },
    observe: async ({ access, host, intercepted }) => {
      let seen = null
      const upstream = []
      const outboundRpc = async (_, request) => {
        seen = await request.text()
        return intercepted ? new Response('local') : null
      }
      const policy = outboundPolicy({ fetch: access, outboundRpc })
      const gateway = createOutboundGateway(policy.allowlist, outboundRpc, async (request) => {
        upstream.push([new URL(request.url).hostname, await request.text()])
        return new Response('sent')
      })
      try {
        const response = await gateway.fetch('https://' + host, { method: 'POST', body: 'receipt' })
        return { seen, upstream, result: await response.text() }
      } catch (error) {
        if (!error.message.startsWith('Network access blocked')) throw error
        return { seen, upstream, result: 'blocked' }
      }
    },
  },
]
