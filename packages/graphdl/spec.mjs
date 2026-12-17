import { parseOperator } from './src/relationship.ts'

import { createHash } from 'node:crypto'
import { Graph, getEntity, getReferencingEntities, validateGraph } from './src/index.ts'
import { deriveContentId, deriveContentHash } from './src/ids/index.ts'

export default [
  {
    id: 'definition-identity',
    given: 'a definition with a nested offer and an ordered build plan',
    when: 'different producers serialize the same object or revise a price or step order',
    then: 'key order never changes its identifier and each material change yields the expected SHA-256 prefix',
    domains: {
      producer: ['agent', 'studio'],
      price: [0, 2500],
      reverse: [false, true],
      prefix: [12, 16],
    },
    model({ price, reverse, prefix }) {
      const steps = reverse ? '["sign","review"]' : '["review","sign"]'
      const text = '{"offer":{"amount":' + price + ',"currency":"USD"},"steps":' + steps + '}'
      const hash = createHash('sha256').update(text).digest('hex').slice(0, prefix)
      return [hash, 'startup_' + hash, 'service_' + hash]
    },
    observe({ producer, price, reverse, prefix }) {
      const steps = ['review', 'sign']
      if (reverse) steps.reverse()
      const input =
        producer === 'agent'
          ? { steps, offer: { currency: 'USD', amount: price } }
          : { offer: { amount: price, currency: 'USD' }, steps }
      return [
        deriveContentHash(input, { prefix }),
        deriveContentId('startup', input, { prefix }),
        deriveContentId('service', input, { prefix }),
      ]
    },
  },
  {
    id: 'relationship-resolution',
    given: 'an order references a customer with an explicit or inferred inverse relationship',
    when: 'a generated graph is checked before publishing with either entity declared first',
    then: 'missing targets fail validation and each valid inverse points back to the order without overwriting cardinality',
    domains: {
      inverse: ['absent', 'one', 'many', 'missing-target'],
      reverse: [false, true],
      match: ['->', '~>'],
    },
    model({ inverse }) {
      if (inverse === 'missing-target') return { errors: ['UNKNOWN_RELATION_TARGET'] }
      return {
        errors: [],
        back: 'Order',
        many: inverse !== 'one',
        references: [{ entity: 'Order', field: 'customer' }],
      }
    },
    observe({ inverse, reverse, match }) {
      const entries = [['Order', { customer: match + 'Customer.orders' }]]
      if (inverse !== 'missing-target') {
        const customer =
          inverse === 'absent'
            ? {}
            : { orders: '<-Order.customer' + (inverse === 'many' ? '[]' : '') }
        entries.push(['Customer', customer])
      }
      const graph = Graph(Object.fromEntries(reverse ? entries.reverse() : entries))
      const errors = validateGraph(graph).errors.map((e) => e.code)
      if (errors.length) return { errors }
      const field = getEntity(graph, 'Customer').fields.get('orders')
      return {
        errors,
        back: field.relatedType,
        many: field.isArray,
        references: getReferencingEntities(graph, 'Customer'),
      }
    },
  },
  {
    id: 'relationship-operators',
    given: 'a customer link with an explicit orders back reference and field modifiers',
    when: 'GraphDL parses the field declaration',
    then: 'the arrow controls direction and matching while modifiers preserve cardinality and indexing',
    domains: {
      arrow: ['->', '<-', '~>', '<~', '', '=>'],
      modifiers: ['', '?', '[]', '#', '[]?#', '#?[]'],
    },
    model: ({ arrow, modifiers }) => {
      if (arrow === '' || arrow === '=>') return null
      return {
        operator: arrow,
        direction: arrow.startsWith('<') ? 'backward' : 'forward',
        matchMode: arrow.includes('~') ? 'fuzzy' : 'exact',
        targetType: 'Customer',
        backref: 'orders',
        ...(modifiers.includes('[]') && { isArray: true }),
        ...(modifiers.includes('?') && { isOptional: true }),
        ...(modifiers.includes('#') && { isIndexed: true }),
      }
    },
    observe: async ({ arrow, modifiers }) => parseOperator(`${arrow}Customer.orders${modifiers}`),
  },
]
