/* eslint-disable @typescript-eslint/no-unused-vars -- only their types are checked */
/** Only for the compiler: see schema-types.test.ts */
import { z } from 'zod'
import { z as z4 } from 'zod/v4'
import { AI, ai, define, defineFunction, generateObject } from '../../src/index.js'
import type { DefinedFunction, FunctionDefinition } from '../../src/index.js'
import type { InferSimpleSchema, ValueOfSchema } from '../../src/schema.js'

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
    kind: 'one' | 'two (number)'
    items: string[]
    deep: { on: boolean }[]
  }
>(true)
// @ts-expect-error a text for a number
tax.call({ amount: '1', count: 1, day: '', kind: 'one', items: [], deep: [] })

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

// AI(), generateObject() and ai
const schema = {
  type: 'food | drink',
  servings: 'Servings (number)',
  steps: [{ text: 'Step' }],
} as const
type Recipe = { type: 'food' | 'drink'; servings: number; steps: { text: string }[] }
const recipes = AI({
  recipe: { type: 'food | drink', servings: 'Servings (number)', steps: [{ text: 'Step' }] },
})
same<Awaited<ReturnType<typeof recipes.recipe>>, Recipe>(true)
const { object } = await generateObject({ model: 'sonnet', prompt: 'x', schema })
same<typeof object, Recipe>(true)
const typed = await generateObject({
  model: 'sonnet',
  prompt: 'x',
  schema: z.object({ n: z.number() }),
})
same<typeof typed.object, { n: number }>(true)

const { result } = await ai`x`
const email: string = await ai`x`.user.email.address
// @ts-expect-error an object, not a text
const text: string = await ai`x`
void [result, email, text]

// Many options
const many = define.generative({
  name: 'many',
  output: 'object',
  args: {},
  returnType: {
    option:
      'o0 | o1 | o2 | o3 | o4 | o5 | o6 | o7 | o8 | o9 | o10 | o11 | o12 | o13 | o14 | o15 | o16 | o17 | o18 | o19 | o20 | o21 | o22 | o23 | o24 | o25 | o26 | o27 | o28 | o29 | o30 | o31 | o32 | o33 | o34 | o35 | o36 | o37 | o38 | o39 | o40 | o41 | o42 | o43 | o44 | o45 | o46 | o47 | o48 | o49 | o50 | o51 | o52 | o53 | o54 | o55 | o56 | o57 | o58 | o59 | o60 | o61 | o62 | o63 | o64 | o65 | o66 | o67 | o68 | o69 | o70 | o71 | o72 | o73 | o74 | o75 | o76 | o77 | o78 | o79 | o80 | o81 | o82 | o83 | o84 | o85 | o86 | o87 | o88 | o89 | o90 | o91 | o92 | o93 | o94 | o95 | o96 | o97 | o98 | o99 | o100 | o101 | o102 | o103 | o104 | o105 | o106 | o107 | o108 | o109 | o110 | o111 | o112 | o113 | o114 | o115 | o116 | o117 | o118 | o119 | o120 | o121 | o122 | o123 | o124 | o125 | o126 | o127 | o128 | o129 | o130 | o131 | o132 | o133 | o134 | o135 | o136 | o137 | o138 | o139 | o140 | o141 | o142 | o143 | o144 | o145 | o146 | o147 | o148 | o149 | o150 | o151 | o152 | o153 | o154 | o155 | o156 | o157 | o158 | o159 | o160 | o161 | o162 | o163 | o164 | o165 | o166 | o167 | o168 | o169 | o170 | o171 | o172 | o173 | o174 | o175 | o176 | o177 | o178 | o179 | o180 | o181 | o182 | o183 | o184 | o185 | o186 | o187 | o188 | o189 | o190 | o191 | o192 | o193 | o194 | o195 | o196 | o197 | o198 | o199 | o200 | o201 | o202 | o203 | o204 | o205 | o206 | o207 | o208 | o209 | o210 | o211 | o212 | o213 | o214 | o215 | o216 | o217 | o218 | o219 | o220 | o221 | o222 | o223 | o224 | o225 | o226 | o227 | o228 | o229 | o230 | o231 | o232 | o233 | o234 | o235 | o236 | o237 | o238 | o239 | o240 | o241 | o242 | o243 | o244 | o245 | o246 | o247 | o248 | o249 | o250 | o251 | o252 | o253 | o254 | o255 | o256 | o257 | o258 | o259 | o260 | o261 | o262 | o263 | o264 | o265 | o266 | o267 | o268 | o269 | o270 | o271 | o272 | o273 | o274 | o275 | o276 | o277 | o278 | o279 | o280 | o281 | o282 | o283 | o284 | o285 | o286 | o287 | o288 | o289 | o290 | o291 | o292 | o293 | o294 | o295 | o296 | o297 | o298 | o299',
  },
})
same<ResultOf<typeof many>['option'] extends `o${number}` ? true : false, true>(true)
same<string extends ResultOf<typeof many>['option'] ? true : false, false>(true)

// A generic function that hands on its types
function make<O, I>(d: FunctionDefinition<O, I>) {
  return defineFunction<O, I>(d)
}
type CodeDef<O, I> = Omit<Extract<FunctionDefinition<O, I>, { type: 'code' }>, 'type'>
function makeCode<O, I>(d: CodeDef<O, I>) {
  return define.code<O, I>(d)
}
void [make, makeCode]
// Handlers whose texts and empty lists TypeScript does not know exactly
const p = define.code({
  name: 'p',
  args: { n: 'N' },
  returnType: { priority: 'high | low' },
  handler: ({ n }) => ({ priority: n.length > 5 ? 'high' : 'low' }),
})
same<ResultOf<typeof p>, { priority: 'high' | 'low' }>(true)
const pa = define.code({
  name: 'p',
  args: { n: 'N' },
  returnType: { priority: 'high | low' },
  handler: async ({ n }) => {
    await 0
    if (n) return { priority: 'high' }
    return { priority: 'low' }
  },
})
const pf = defineFunction({
  type: 'code',
  name: 'p',
  args: { n: 'N' },
  returnType: { list: [{ priority: 'high | low', tags: ['T'] }] },
  handler: ({ n }) => ({ list: [{ priority: n ? 'high' : 'low', tags: [] }] }),
})
const pl = defineFunction({
  type: 'code',
  name: 'p',
  args: { n: 'N' },
  returnType: { list: ['x'] },
  handler: ({ n }) => ({ list: [] }),
})
const p0 = define.code({
  name: 'p',
  args: {},
  returnType: { priority: 'high | low' },
  handler: () => ({ priority: 'high' }),
})
const p1 = define.code({
  name: 'p',
  args: { n: 'N' },
  returnType: 'high | low',
  handler: ({ n }) => (n ? 'high' : 'low'),
})
const p2 = define.code({
  name: 'p',
  args: { n: 'N' },
  handler: ({ n }) => {
    const out = { priority: n }
    return out
  },
  returnType: { priority: 'P' },
})
const p3 = define.code({
  name: 'p',
  args: { n: 'N' },
  handler({ n }) {
    return { priority: n ? 'high' : 'low' }
  },
  returnType: { priority: 'high | low' },
})
const p4 = define.code({
  name: 'p',
  args: { n: 'N' },
  handler: ({ n }) => {
    const r = []
    if (n) r.push({ priority: 'high' as const })
    return { r }
  },
  returnType: { r: [{ priority: 'high | low' }] },
})
const p5 = define.code({
  name: 'p',
  args: { n: 'N' },
  returnType: { priority: 'high | low' },
  handler: ({ n }) => {
    const result = { priority: n.length > 5 ? 'high' : 'low' }
    return result
  },
})
const p6 = define.code({
  name: 'p',
  args: { n: 'N' },
  returnType: { priority: 'high | low' },
  handler: ({ n }) => {
    let priority = 'low'
    if (n) priority = 'high'
    return { priority }
  },
})
define.code({
  name: 'p',
  args: { n: 'N' },
  returnType: { priority: 'high | low' },
  // @ts-expect-error a number is no option
  handler: ({ n }) => ({ priority: 5 }),
})
const noRet = define.code({ name: 'x', args: { a: 'A (number)' }, handler: async ({ a }) => a + 1 })
same<ResultOf<typeof noRet>, number>(true)
void [pa, pf, pl, p0, p1, p2, p3, p4, p5, p6]
// Zod 4
const s4 = z4.object({ n: z4.number(), k: z4.enum(['a', 'b']) })
const f4 = define.generative({ name: 'z', output: 'object', args: s4, returnType: s4 })
same<ResultOf<typeof f4>, { n: number; k: 'a' | 'b' }>(true)
same<ValueOfSchema<typeof s4>, { n: number; k: 'a' | 'b' }>(true)
const s3 = z.object({ n: z.number() })
same<ValueOfSchema<typeof s3>, { n: number }>(true)
const g4 = async () => {
  const { object } = await generateObject({ model: 'sonnet', prompt: '', schema: s4 })
  same<typeof object, { n: number; k: 'a' | 'b' }>(true)
}
void g4

// A variable with a type of its own needs both types
interface Args {
  amount: number
}
const typedDef: FunctionDefinition<number, Args> = {
  type: 'code',
  name: 'x',
  args: { amount: 1 },
  handler: ({ amount }) => amount,
}
const td = defineFunction<number, Args>(typedDef)
declare const anyDef: any
const an = defineFunction(anyDef)
const maybe = defineFunction({
  type: 'code',
  name: 'x',
  args: { a: 'A' },
  returnType: undefined,
  handler: ({ a }) => a,
})
const inline = defineFunction({
  type: 'code',
  name: 'x',
  args: { a: 'A' },
  returnType: 'R (number)',
  code: 'return 1',
})
same<ResultOf<typeof inline>, number>(true)
const hs = defineFunction({
  type: 'human',
  name: 'x',
  channel: 'web',
  instructions: 'i',
  args: { a: 'A' },
  returnType: { ok: 'x (boolean)' },
})
same<ResultOf<typeof hs>, { ok: boolean }>(true)
const noR = defineFunction({ type: 'generative', name: 'x', output: 'string', args: { a: 'A' } })
const rs = noR.call({ a: 'x' })
const cfg = { priority: 'high | low' } as const
const vr = define.code({
  name: 'x',
  args: { a: 'A' },
  returnType: cfg,
  handler: ({ a }) => ({ priority: a ? 'high' : 'low' }),
})
void [td, an, maybe, rs, vr]

same<InferSimpleSchema<{ a: 'A (number)' }>, { a: number }>(true)
