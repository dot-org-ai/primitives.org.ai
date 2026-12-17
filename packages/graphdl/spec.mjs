import { parseOperator } from './src/relationship.ts'

export default [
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
