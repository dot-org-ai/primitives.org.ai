/**
 * Finds where strings and regular expressions in JavaScript text end
 *
 * A text can have thousands of quotes that nothing closes. So each part of it is read once, and a start
 * inside a part that did not end before is known not to end.
 *
 * @packageDocumentation
 */

const LINE_END = /[\n\r\u2028\u2029]/

/** Finds the ends of strings. Ask for places in the order of the text. */
export class Strings {
  /** Up to where the last string without an end goes, for each quote sign */
  private readonly unclosed: Record<string, number> = {}

  /**
   * @param pattern - Sticky. Matches a quote and all that can follow in the string, and has the closing
   * quote as its only group.
   */
  constructor(private readonly text: string, private readonly pattern: RegExp) {}

  /** The end of the string that starts at a quote, or undefined if it does not end */
  endAt(position: number): number | undefined {
    const quote = this.text[position]!
    // The quote here is escaped in the string before it, so all after it reads the same
    if (position < (this.unclosed[quote] ?? 0)) return undefined
    this.pattern.lastIndex = position
    const match = this.pattern.exec(this.text)
    if (match?.[1]) return this.pattern.lastIndex
    this.unclosed[quote] = this.pattern.lastIndex
    return undefined
  }
}

/** Finds the ends of regular expressions. Ask for places in the order of the text. */
export class RegularExpressions {
  /** The places that were read, twice for each: outside and inside of `[…]` */
  private readonly read = new Set<number>()

  constructor(private readonly text: string) {}

  /** The end of the regular expression that starts at a slash, or undefined if it does not end */
  endAt(position: number): number | undefined {
    const { text } = this
    let at = position + 1
    if (text[at] === '/' || text[at] === '*') return undefined
    for (let inClass = false; inClass || text[at] !== '/'; at++) {
      const place = 2 * at + (inClass ? 1 : 0)
      const char = text[at]
      // From a place that was read before, it does not end either
      if (char === undefined || char === '\n' || this.read.has(place)) return undefined
      this.read.add(place)
      if (char === '\\') {
        const escaped = text[++at]
        if (escaped === undefined || LINE_END.test(escaped)) return undefined
      } else if (char === '[') inClass = true
      else if (char === ']') inClass = false
    }
    const flags = /[a-z]*/y
    flags.lastIndex = at + 1
    flags.test(text)
    return flags.lastIndex
  }
}
