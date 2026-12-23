/** Only for the compiler: see define-types.test.ts */
import { z } from 'zod'
import { define, defineFunction } from '../../src/index.js'
import type { DefinedFunction, FunctionDefinition } from '../../src/index.js'

type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
const same = <A, B>(_same: Same<A, B>) => {}
type ArgsOf<T> = T extends DefinedFunction<any, infer Args> ? Args : never
type ResultOf<T> = T extends DefinedFunction<infer Result, any> ? Result : never

// From the schemas
const tax = defineFunction({
  type: 'code',
  name: 'tax',
  args: {
    amount: 'Amount (Number)',
    count: 'Count(integer)',
    day: 'Day (date)',
    kind: 'one | two (number)',
    items: ['Item (number)'],
    deep: [{ on: 'On (boolean)' }],
  },
  returnType: 'Tax (number)',
  handler: ({ amount, count, deep }) => amount * count + (deep[0]!.on ? 1 : 0),
})
same<ResultOf<typeof tax>, number>(true)
same<
  ArgsOf<typeof tax>,
  {
    amount: number
    count: number
    day: string
    kind: string
    items: string[]
    deep: { on: boolean }[]
  }
>(true)
// @ts-expect-error a text for a number
tax.call({ amount: '1', count: 1, day: '', kind: '', items: [], deep: [] })

const zod = define.human({
  name: 'zod',
  channel: 'web',
  instructions: 'x',
  args: z.object({ n: z.number() }),
  returnType: z.object({ ok: z.boolean() }),
})
same<ArgsOf<typeof zod>, { n: number }>(true)
same<ResultOf<typeof zod>, { ok: boolean }>(true)

const scored = define.generative({
  name: 'scored',
  output: 'object',
  args: { text: 'Text' },
  returnType: { score: 'Score (integer)', tags: ['Tag'] },
})
same<ResultOf<typeof scored>, { score: number; tags: string[] }>(true)

// From the handler, if there is no schema for the result
const plusOne = define.code({
  name: 'x',
  args: { a: 'A (number)' },
  handler: async ({ a }) => a + 1,
})
same<ResultOf<typeof plusOne>, number>(true)

// From the caller
interface Trip {
  days: number
}
const trip = define.generative<Trip, { budget: number }>({
  name: 'trip',
  output: 'object',
  args: { budget: 'Budget (number)' },
  returnType: { days: 'Days (number)' },
})
same<ResultOf<typeof trip>, Trip>(true)
same<ArgsOf<typeof trip>, { budget: number }>(true)
defineFunction<number, any>({
  type: 'code',
  name: 'x',
  args: { a: 'A' },
  handler: ({ a }) => a + 1,
})

// @ts-expect-error a number has no toUpperCase()
define.code({ name: 'x', args: { a: 'A (number)' }, handler: ({ a }) => a.toUpperCase() })
define.code({
  name: 'x',
  args: { a: 'A (number)' },
  returnType: 'R (number)',
  // @ts-expect-error a text is not what the schema says
  handler: ({ a }) => String(a),
})

// A definition that is not known here
declare const definition: FunctionDefinition
const defined = defineFunction(definition)
same<typeof defined, DefinedFunction>(true)
