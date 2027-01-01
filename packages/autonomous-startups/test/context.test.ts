import { expect, expectTypeOf, it } from 'vitest'
import { startupContext } from '../src/context.js'
import { defineStartup } from '../src/primitives.js'
import { validateStartup } from '../src/validate.js'

it('exposes the startup identity and readiness without binding lifecycle actions', () => {
  const definition = defineStartup({ name: 'Pilot', business: { name: 'Example' } })
  const $ = startupContext(definition).members
  expectTypeOf($.startup.state).toEqualTypeOf<'idea'>()
  expect($.startup.$id).toBe(definition.startup.$id)
  expect($.startup.name).toBe('Pilot')
  expect($.startup.validate()).toEqual(validateStartup(definition))
  expect($.startup).not.toHaveProperty('advance')
  expect($.startup).not.toHaveProperty('principal')
})
