/**
 * The options of a decision, as a model sees them and answers with them.
 *
 * @internal Shared with autonomous-agents
 */

/** What to ask the model for in a schema, next to a prompt with `numbered()` options */
export const CHOICE_INDEX = 'The number in front of the chosen option (number)'

/** The options for a prompt, each with its index in front */
export function numbered(options: readonly unknown[]): string {
  return options
    .map((option, i) => `${i}. ${typeof option === 'object' ? JSON.stringify(option) : option}`)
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

/** A value as text, the same for a copy, also when its keys have another order */
export function textOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  return JSON.stringify(value, (_key, part: unknown) =>
    typeof part === 'object' && part !== null && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)))
      : part
  )
}

/** The option that a worker answered with, which may be a copy or its text */
export function offered<T>(options: readonly T[], answer: unknown, who: string): T {
  const same = options.findIndex((option) => Object.is(option, answer))
  if (same !== -1) return options[same] as T
  let texts = [textOf(answer)]
  if (typeof answer === 'string') {
    try {
      texts = [answer, textOf(JSON.parse(answer))]
    } catch {
      // It is not JSON
    }
  }
  const equal = options.findIndex((option) => {
    const text = textOf(option)
    return text !== undefined && texts.includes(text)
  })
  if (equal !== -1) return options[equal] as T
  throw new Error(`${who} chose none of the options: ${textOf(answer)}`)
}
