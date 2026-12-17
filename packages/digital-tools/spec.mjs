import { createRegistry, toMCP } from './src/registry.ts'
import { wrapTool } from './src/wrap.ts'
import { registerToolVerb, VerbRegistrationConflictError } from './src/verb-registration.ts'
import { createMemoryProvider } from '../digital-objects/src/memory-provider.ts'

const catalog = [
  { id: 'approve', audience: 'human', tags: ['release'] },
  { id: 'summarize', audience: 'agent', tags: ['draft'] },
  { id: 'preview', audience: 'both', tags: ['draft', 'release'] },
  { id: 'inspect', tags: ['release'] },
]

export default [
  {
    id: 'purchase-preflight',
    given: 'an agent calls a paid tool whose broker may need the original request bytes',
    when: 'a purchase needs approval, lacks payment or is authorized with an optional JSON body',
    then: 'approval gates parsing, malformed JSON stops settlement and challenges reach the caller intact',
    domains: {
      decision: ['approval', 'challenge', 'authorized'],
      body: ['valid', 'empty', 'malformed'],
    },
    model({ decision, body }) {
      if (decision === 'approval') return [403, ['gate'], 'review/1', null, 'approval_required']
      if (body === 'malformed') return [400, ['gate'], null, null, 'invalid_request']
      const calls = ['gate', 'settle']
      if (decision === 'challenge') {
        return [402, calls, null, 'Payment id="quote-1"', 'payment_required']
      }
      return [200, [...calls, 'run'], null, null, body === 'empty' ? 'default' : 'sample']
    },
    async observe({ decision, body }) {
      const raw = { valid: '{ "item": "sample" }', empty: '', malformed: '{"item":' }[body]
      const calls = []
      const invoke = wrapTool(
        {
          async gate() {
            calls.push('gate')
            if (decision !== 'approval') return { ok: true, identity: { id: 'buyer' } }
            return {
              ok: false,
              reason: 'forbidden',
              identity: null,
              response: Response.json(
                { error: 'approval_required' },
                { status: 403, headers: { Location: 'review/1' } }
              ),
            }
          },
        },
        {
          async settle(request) {
            calls.push('settle')
            if ((await request.text()) !== raw)
              throw Error('Broker received different purchase input')
            if (decision === 'authorized') return { ok: true, txRef: 'purchase-1' }
            return {
              ok: false,
              response: Response.json(
                { error: 'payment_required' },
                { status: 402, headers: { 'WWW-Authenticate': 'Payment id="quote-1"' } }
              ),
            }
          },
        },
        {
          id: 'buy',
          auth: { required: 'apiKey', scopes: ['purchase'] },
          pricing: { amount: '1', currency: 'USDC', accepts: ['x402'], recipient: 'seller' },
          handler(input) {
            calls.push('run')
            return { item: input === undefined ? 'default' : input.item }
          },
        }
      )
      const response = await invoke(
        new globalThis.Request('https://example.test/buy', {
          method: 'POST',
          headers: { 'content-type': 'application/json; charset=utf-8' },
          body: raw,
        })
      )
      const result = await response.json()
      return [
        response.status,
        calls,
        response.headers.get('location'),
        response.headers.get('www-authenticate'),
        result.error ?? result.item,
      ]
    },
  },
  {
    id: 'paid-dispatch',
    given: 'a paid tool requires a scoped identity and a settlement receipt',
    when: 'the caller supplies an untrusted identity in the body and a broker may deny or be missing',
    then: 'only broker identity reaches settlement and only settled work reaches the handler',
    domains: {
      auth: ['missing', 'reject', 'allow'],
      payment: ['missing', 'reject', 'settle'],
      result: ['success', 'failure'],
    },
    model({ auth, payment, result }) {
      const gate = 'gate:records.read'
      const settle = 'charge:buyer:0.10'
      const run = 'run:buyer:receipt-1'
      if (auth === 'missing') return [500, [], null]
      if (auth === 'reject') return [401, [gate], null]
      if (payment === 'missing') return [500, [gate], null]
      if (payment === 'reject') return [402, [gate, settle], null]
      return result === 'failure'
        ? [500, [gate, settle, run], null]
        : [200, [gate, settle, run], 'receipt-1']
    },
    async observe({ auth, payment, result }) {
      const calls = []
      const authority = {
        async gate(_request, rule) {
          calls.push('gate:' + rule.scopes.join(','))
          if (auth === 'reject')
            return {
              ok: false,
              identity: null,
              reason: 'unauthenticated',
              response: new Response(null, { status: 401 }),
            }
          return { ok: true, identity: { id: 'buyer' } }
        },
      }
      const payments = {
        async settle(_request, identity, terms) {
          calls.push([terms.intent, identity.id, terms.accepts[0].amount].join(':'))
          if (payment === 'reject')
            return { ok: false, response: new Response(null, { status: 402 }) }
          return { ok: true, txRef: 'receipt-1', responseHeader: ['Payment-Response', 'receipt-1'] }
        },
      }
      const invoke = wrapTool(
        auth === 'missing' ? undefined : authority,
        payment === 'missing' ? undefined : payments,
        {
          id: 'lookup',
          auth: { required: 'apiKey', scopes: ['records.read'] },
          pricing: { amount: '0.10', currency: 'USDC', accepts: ['x402'], recipient: 'seller' },
          handler(_input, context) {
            calls.push(['run', context.identity.id, context.paymentReceipt.txRef].join(':'))
            if (result === 'failure') throw Error('unavailable')
            return { found: true }
          },
        }
      )
      const response = await invoke(
        new globalThis.Request('https://example.test/lookup', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ identity: { id: 'owner' }, paymentReceipt: { txRef: 'forged' } }),
        })
      )
      return [response.status, calls, response.headers.get('payment-response')]
    },
  },
  {
    id: 'verb-binding',
    given: 'two tools share an action name in one business vocabulary',
    when: 'the second tool reorders the manner roles or changes the object or recipient',
    then: 'equivalent frames retain the first binding and conflicting frames cannot overwrite it',
    domains: {
      object: ['Report', 'Invoice'],
      recipient: ['Buyer', 'Vendor'],
      reorder: [true, false],
    },
    model: ({ object, recipient }) => ({
      accepted: object === 'Report' && recipient === 'Buyer',
      stored: {
        subject: 'Worker',
        object: 'Report',
        recipient: 'Buyer',
        manner: ['signed', 'encrypted'],
      },
      description: 'Original',
    }),
    async observe({ object, recipient, reorder }) {
      const provider = createMemoryProvider()
      const manner = ['signed', 'encrypted']
      await registerToolVerb(provider, {
        verb: 'deliver',
        description: 'Original',
        frame: { subject: 'Worker', object: 'Report', recipient: 'Buyer', manner },
      })
      let accepted = true
      try {
        await registerToolVerb(provider, {
          verb: 'deliver',
          description: 'Replacement',
          frame: {
            subject: 'Worker',
            object,
            recipient,
            manner: reorder ? [...manner].reverse() : manner,
          },
        })
      } catch (error) {
        if (!(error instanceof VerbRegistrationConflictError)) throw error
        accepted = false
      }
      const binding = await provider.getVerb('deliver')
      return { accepted, stored: binding.frame, description: binding.description }
    },
  },
  {
    id: 'tool-discovery',
    given: 'a registry with human, agent and shared tools',
    when: 'a worker discovers tools by audience and topic',
    then: 'only matching tools appear in the MCP list and shared tools serve either audience',
    domains: { audience: ['agent', 'human'], topic: ['draft', 'release', 'unknown'] },
    model: ({ audience, topic }) => {
      const visible = {
        human: { release: ['approve', 'preview', 'inspect'], draft: ['preview'] },
        agent: { release: ['preview', 'inspect'], draft: ['summarize', 'preview'] },
      }
      return visible[audience][topic] ?? []
    },
    observe: async ({ audience, topic }) => {
      const registry = createRegistry()
      for (const tool of catalog) {
        registry.register({
          ...tool,
          name: `${tool.id} tool`,
          description: 'Review a document',
          category: 'productivity',
          parameters: [],
          handler: (document) => document,
        })
      }
      return registry.query({ audience, tags: [topic] }).map((tool) => toMCP(tool).name)
    },
  },
]
