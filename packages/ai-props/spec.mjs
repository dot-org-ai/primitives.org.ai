import { validateProps } from './src/validate.ts'

export default [
  {
    id: 'line-item-quantities',
    given: 'two generated order lines with optional numeric quantities',
    when: 'the order is validated before rendering',
    then: 'each mistyped quantity is reported at its exact line index',
    domains: { first: [0, '0', null], second: [2, '2', false, null] },
    model: ({ first, second }) => {
      const paths = [first, second].flatMap((value, i) =>
        value === null || Number.isFinite(value) ? [] : [`lines[${i}].quantity`]
      )
      return { valid: paths.length === 0, paths }
    },
    observe: async ({ first, second }) => {
      const result = validateProps(
        { lines: [{ quantity: first }, { quantity: second }] },
        { lines: [{ quantity: 'Units (number)' }] }
      )
      return { valid: result.valid, paths: result.errors.map((error) => error.path) }
    },
  },
]
