/**
 * The options of a decision, as a model sees them and answers with them.
 *
 * @internal Shared with autonomous-agents
 */

/** What to ask the model for in a schema, next to a prompt with `numbered()` options */
export const CHOICE_INDEX = 'The number in front of the chosen option (number)'

/**
 * The options for a prompt, each on one line with its index in front. A text is JSON too, so
 * that a line break in it cannot start another option.
 */
export function numbered(options: readonly unknown[]): string {
  const isJson = (option: unknown) => typeof option === 'object' || typeof option === 'string'
  return options
    .map((option, i) => `${i}. ${isJson(option) ? JSON.stringify(option) : String(option)}`)
    .join('\n')
}

export function isIndexOf(options: readonly unknown[], index: unknown): index is number {
  return Number.isInteger(index) && (index as number) >= 0 && (index as number) < options.length
}

/** The option with the number that a model gave. Throws if there is none. */
export function optionAt<T>(options: readonly T[], index: unknown, who: string): T {
  if (isIndexOf(options, index)) return options[index] as T
  throw new Error(`${who} chose none of the options: ${JSON.stringify(index)}`)
}

/** A value as text for a person */
export const textOf = (value: unknown) => (typeof value === 'string' ? value : jsonOf(value))

/** The JSON of a value, the same for a copy, also when its keys have another order */
export function jsonOf(value: unknown): string | undefined {
  return JSON.stringify(value, (_key, part: unknown) =>
    typeof part === 'object' && part !== null && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)))
      : part
  )
}

/**
 * The option that a worker answered with, which may be a copy that went through JSON, or its
 * JSON text.
 *
 * @throws If it is none of the options, or fits several that are not the same data
 */
export function offered<T>(options: readonly T[], answer: unknown, who: string): T {
  // Text and `null` can also be the copy of another value, such as a Date or NaN
  const itself = options.indexOf(answer as T)
  if (itself !== -1 && typeof answer !== 'string' && answer !== null) return options[itself] as T

  const copies = [jsonOf(answer)]
  if (typeof answer === 'string') {
    try {
      copies.push(jsonOf(JSON.parse(answer)))
    } catch {
      // It is not JSON
    }
  }
  const [option, ...others] = options.filter((option) => {
    const json = jsonOf(option)
    return Object.is(option, answer) || (json !== undefined && copies.includes(json))
  })
  if (option === undefined) throw new Error(`${who} chose none of the options: ${textOf(answer)}`)
  if (others.every((other) => sameData(option, other))) return option
  throw new Error(`${who} chose ${textOf(answer)}, which fits more than one of the options`)
}

/** Whether two values are equal. Those that are not plain data, such as a Set, are not compared. */
function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (!isPlain(a) || !isPlain(b) || Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && sameData(a[key], b[key]))
  )
}

function isPlain(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const prototype = Object.getPrototypeOf(value)
  return Array.isArray(value) || prototype === Object.prototype || prototype === null
}
