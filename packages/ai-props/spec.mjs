import {
  getMissingFromSchema,
  hasRequiredProps,
  isComplete,
  sanitizeProps,
  validateProps,
  assertValidProps,
} from './src/validate.ts'
export default [
  {
    id: 'definition-projection',
    given: 'a generated offer with optional private input and possibly missing or mistyped fields',
    when: 'the builder projects the declared fields and checks completeness and shape',
    then: 'zero survives, extra fields stay private and a complete but mistyped price fails validation',
    domains: { name: ['basic', null], price: [0, 29, '29', null], extra: [true, false] },
    model({ name, price }) {
      const fields = {}
      const missing = []
      if (name === null) missing.push('name')
      else fields.name = name
      if (price === null) missing.push('price')
      else fields.price = price
      return {
        fields,
        missing,
        complete: missing.length === 0,
        required: name !== null,
        valid: price !== '29',
      }
    },
    observe({ name, price, extra }) {
      const raw = { name, price }
      if (extra) raw.internal = 'private'
      for (const key of Object.keys(raw)) if (raw[key] === null) delete raw[key]
      const schema = { name: 'Offer (string)', price: 'Minor units (number)' }
      const fields = sanitizeProps(raw, schema)
      let valid = true
      try {
        assertValidProps(fields, schema)
      } catch (error) {
        if (!error.message.startsWith('Invalid props: price:')) throw error
        valid = false
      }
      return {
        fields,
        missing: getMissingFromSchema(fields, schema),
        complete: isComplete(fields, schema),
        required: hasRequiredProps(fields, ['name']),
        valid,
      }
    },
  },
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
