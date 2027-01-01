/**
 * Reads the texts of a definition, such as `Who signs ->Contact.contracts[role=owner]`.
 *
 * By hand and not with one pattern, because a pattern with several parts that can hold blanks tries
 * each way to divide a long run of them. Here the time grows with the length of the text.
 */

/** What `.` does not match in a pattern */
const LINE_END = /[\n\r\u2028\u2029]/

/**
 * Splits a text at the first operator that has a text on one line after it, and before it nothing or a
 * text on one line. Line breaks around the operator do not count. This is
 * `/^(.*?)\s*(operator)\s*(.+)$/`, without the blanks around both texts.
 *
 * @param operators - A longer one comes before one with which it starts
 */
export function splitAtOperator<Operator extends string>(
  text: string,
  operators: readonly Operator[]
): { before: string; operator: Operator; after: string } | undefined {
  // Between the first and the last line break around the operator, there is nothing else
  let first = 0
  let last = text.length
  const lineEnd = text.search(LINE_END)
  if (lineEnd >= 0) {
    last = text.length - text.slice(lineEnd).trimStart().length
    let end = text.length
    while (!LINE_END.test(text[end - 1]!)) end--
    first = text.slice(0, end).trimEnd().length
  }
  const longest = Math.max(...operators.map((operator) => operator.length))
  for (let at = Math.max(0, first - longest); at <= last; at++) {
    for (const operator of operators) {
      const end = at + operator.length
      if (end < first || !text.startsWith(operator, at)) continue
      const after = textOfLine(text.slice(end))
      if (after !== undefined) {
        return { before: text.slice(0, at).trim(), operator, after: after.trim() }
      }
    }
  }
  return undefined
}

/** The text without the blanks before it, or the last blank if there is nothing else */
export function textOfLine(text: string): string | undefined {
  const found = text.trimStart() || text.slice(-1)
  return found && !LINE_END.test(found) ? found : undefined
}

/** The first `[…]` that is not empty: where it starts and ends, and what is in it */
export function firstBrackets(
  text: string
): { start: number; end: number; content: string } | undefined {
  let start = text.indexOf('[')
  while (start >= 0 && text[start + 1] === ']') start = text.indexOf('[', start + 1)
  const close = start < 0 ? -1 : text.indexOf(']', start)
  if (close < 0) return undefined
  return { start, end: close + 1, content: text.slice(start + 1, close) }
}

/**
 * The value after the `=` of a field such as `string = "a b"`, and where the `=` is. The value has no
 * quotes in it, so it starts after the first `=` that has none but those around it.
 *
 * @param text - Without blanks at its end
 */
export function defaultValueOf(text: string): { start: number; value: string } | undefined {
  const body = text.endsWith('"') ? text.slice(0, -1) : text
  const quote = body.lastIndexOf('"')
  const before = body.slice(0, Math.max(quote, 0)).trimEnd()
  if (before.endsWith('=')) return { start: before.length - 1, value: body.slice(quote + 1).trim() }
  const start = body.indexOf('=', quote + 1)
  return start < 0 ? undefined : { start, value: body.slice(start + 1).trim() }
}
