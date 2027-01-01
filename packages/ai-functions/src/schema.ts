/**
 * Simplified schema syntax for AI generation
 *
 * Converts human-readable schema definitions to Zod schemas:
 * - 'description' → z.string().describe('description')
 * - 'description (number)' → z.number().describe('description')
 * - 'description (boolean)' → z.boolean().describe('description')
 * - 'description (integer)' → z.number().int().describe('description')
 * - 'description (date)' → z.string().datetime().describe('description')
 * - 'opt1 | opt2 | opt3' → z.enum(['opt1', 'opt2', 'opt3'])
 * - ['description'] → z.array(z.string()).describe('description')
 * - { nested } → z.object() recursively
 *
 * @packageDocumentation
 */

import { z, type ZodType, type ZodTypeAny } from 'zod'
import { isZodSchema } from './type-guards.js'

/**
 * Simplified schema types
 */
export type SimpleSchema =
  | string // z.string().describe(value)
  | [string] // z.array(z.string()).describe(value)
  | [number] // z.array(z.number()).describe(value)
  | [SimpleSchema] // z.array(converted).describe(value)
  | { [key: string]: SimpleSchema } // z.object() recursively
  | ZodTypeAny // Pass-through for actual Zod schemas

/**
 * Convert a simplified schema to a Zod schema
 *
 * @example
 * ```ts
 * import { schema } from 'ai-functions'
 * import { z } from 'zod'
 *
 * // These are equivalent:
 * const simple = schema({
 *   name: 'What is the recipe name?',
 *   ingredients: ['List all ingredients'],
 *   steps: ['List all cooking steps'],
 * })
 *
 * const zod = z.object({
 *   name: z.string().describe('What is the recipe name?'),
 *   ingredients: z.array(z.string()).describe('List all ingredients'),
 *   steps: z.array(z.string()).describe('List all cooking steps'),
 * })
 * ```
 */
export function schema<T extends SimpleSchema>(input: T): ZodTypeAny {
  return convertToZod(input)
}

function convertToZod(input: SimpleSchema): ZodTypeAny {
  // Already a Zod schema - pass through
  if (isZodSchema(input)) {
    return input
  }

  // String handling
  if (typeof input === 'string') {
    // Enum syntax: 'option1 | option2 | option3'
    if (input.includes(' | ')) {
      const options = input.split(' | ').map((s) => s.trim())
      return z.enum(options as [string, ...string[]])
    }

    // Type hint syntax: 'description (type)'
    const typeMatch = input.match(/^(.+?)(?:(?<!\s)|(?<=^.))\s*\((number|boolean|integer|date)\)$/i)
    if (typeMatch) {
      const [, description, type] = typeMatch
      const desc = description!.trim()
      switch (type!.toLowerCase()) {
        case 'number':
          return z.number().describe(desc)
        case 'integer':
          return z.number().int().describe(desc)
        case 'boolean':
          return z.boolean().describe(desc)
        case 'date':
          return z.string().datetime().describe(desc)
        default:
          return z.string().describe(desc)
      }
    }

    // Regular string description → z.string().describe()
    return z.string().describe(input)
  }

  // Array with single element → z.array().describe()
  if (Array.isArray(input) && input.length === 1) {
    const [desc] = input

    // [string] → z.array(z.string()).describe(string)
    if (typeof desc === 'string') {
      return z.array(z.string()).describe(desc)
    }

    // [number] → z.array(z.number()) - number as type indicator
    if (typeof desc === 'number') {
      return z.array(z.number())
    }

    // [SimpleSchema] → z.array(converted)
    return z.array(convertToZod(desc as SimpleSchema))
  }

  // Several texts → also one z.array(z.string()), not an object with the keys 0 and 1
  const list: unknown = input
  if (Array.isArray(list) && list.length > 1 && list.every((item) => typeof item === 'string')) {
    return z.array(z.string()).describe(list.join(', '))
  }

  // Object → z.object() with recursive conversion
  if (typeof input === 'object' && input !== null) {
    const shape: Record<string, ZodTypeAny> = {}

    for (const [key, value] of Object.entries(input)) {
      shape[key] = convertToZod(value as SimpleSchema)
    }

    return z.object(shape)
  }

  // Fallback - shouldn't reach here
  return z.unknown()
}

/**
 * The type of the values that `schema()` accepts for a schema, with the type hints `(number)`, `(integer)` and
 * `(boolean)`, and with `'low | high'` as these two texts. A text that TypeScript does not know, such as that of a variable, is a `string`.
 */
export type ValueOfSchema<T> = Value<T, false>

/**
 * What a handler may return for a schema: as {@link ValueOfSchema}, but any text where the schema has options.
 * TypeScript takes `n > 5 ? 'high' : 'low'` in an object for a `string`.
 */
export type HandlerValueOfSchema<T> = Value<T, true>

/** @deprecated Use {@link ValueOfSchema} */
export type InferSimpleSchema<T> = ValueOfSchema<T>

type Value<T, TAnyText extends boolean> = T extends { _zod: { output: infer Output } } // Zod 4
  ? Output
  : T extends ZodType<infer Output>
  ? Output
  : T extends string
  ? T extends `${string} | ${string}`
    ? TAnyText extends true
      ? string
      : OptionsOf<T>
    : ValueOfHint<Lowercase<T>>
  : T extends readonly [infer Item]
  ? (Item extends string ? string : Item extends number ? number : Value<Item, TAnyText>)[]
  : T extends object
  ? { -readonly [K in keyof T]: Value<T[K], TAnyText> }
  : unknown

/** `'low | high'` as `'low' | 'high'`. `Found` makes this a tail call, which TypeScript can repeat 1,000 times. */
type OptionsOf<T extends string, Found = never> = T extends `${infer Option} | ${infer Rest}`
  ? OptionsOf<Rest, Found | Trimmed<Option>>
  : Found | Trimmed<T>

type Trimmed<T extends string> = T extends ` ${infer Rest}` | `${infer Rest} ` ? Trimmed<Rest> : T

type ValueOfHint<T extends string> = T extends `${infer _First}${string}(${'number' | 'integer'})`
  ? number
  : T extends `${infer _First}${string}(boolean)`
  ? boolean
  : string
