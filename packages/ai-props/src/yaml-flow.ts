/**
 * The values of YAML that mark their own end: texts in quotes, and lists and objects in brackets.
 */

/** How many lists and objects can be in one another */
export const MAX_YAML_DEPTH = 100

const DOUBLE = String.raw`"([^"\\]*(?:\\[^][^"\\]*)*)"`
const SINGLE = String.raw`'([^']*(?:''[^']*)*)'`
const QUOTED = new RegExp(`${DOUBLE}|${SINGLE}`, 'y')

const ESCAPES: Record<string, string> = {
  ...{ '0': '\0', a: '\x07', b: '\b', t: '\t', n: '\n', v: '\v', f: '\f', r: '\r', e: '\x1b' },
  ...{ '"': '"', '/': '/', '\\': '\\' },
  ...{ N: '\x85', _: '\xa0', L: '\u2028', P: '\u2029' },
}

/**
 * Reads what `fold` would lose: a line break after `\` is no blank, and a blank after `\` stays.
 * Blank lines after such a line break are line breaks.
 */
function readEscapedSpace(text: string): string {
  return text.replace(/\\(?:\r?\n((?:[ \t\r]*\n)*)[ \t]*|[^])/g, (escape, blankLines?: string) => {
    if (blankLines !== undefined) return '\\n'.repeat(blankLines.split('\n').length - 1)
    return escape === '\\ ' ? '\\x20' : escape === '\\\t' ? '\\t' : escape
  })
}

/** Joins the lines of a text. A line break is a blank, and blank lines are line breaks. */
function fold(text: string): string {
  const [first = '', ...rest] = text.split('\n')
  if (rest.length === 0) return text
  let result = first.trimEnd()
  let blankLines = 0
  for (const [index, line] of rest.entries()) {
    const isLast = index === rest.length - 1
    const part = isLast ? line.trimStart() : line.trim()
    if (part === '' && !isLast) {
      blankLines++
      continue
    }
    result += ('\n'.repeat(blankLines) || ' ') + part
    blankLines = 0
  }
  return result
}

/** Reads the text in quotes at `start`. An escape that YAML does not know stays as it is. */
export function readQuoted(source: string, start = 0): { value: string; end: number } | undefined {
  QUOTED.lastIndex = start
  const [full, double, single] = QUOTED.exec(source) ?? []
  if (full === undefined) return undefined
  const value =
    double === undefined
      ? fold(single!).replaceAll("''", "'")
      : fold(readEscapedSpace(double)).replace(
          /\\(?:x([\da-fA-F]{2})|u([\da-fA-F]{4})|U(00(?:0[\da-fA-F]|10)[\da-fA-F]{4})|([^]))/g,
          (escape, x?: string, u?: string, long?: string, letter?: string) =>
            letter === undefined
              ? String.fromCodePoint(parseInt((x ?? u ?? long)!, 16))
              : ESCAPES[letter] ?? escape
        )
  return { value, end: start + full.length }
}

/** Whether a number shows the digits that it was read from */
function isSameWhole(text: string, number: number): boolean {
  return String(number) === text.replace(/^(-?)\+?0*/, '$1')
}

/** A text without quotes, as the type that it looks like */
export function plainValue(text: string): string | number | boolean {
  if (text === 'true') return true
  if (text === 'false') return false
  if (/^[-+]?\.(?:inf|Inf|INF)$/.test(text)) return text.startsWith('-') ? -Infinity : Infinity
  if (/^\.(?:nan|NaN|NAN)$/.test(text)) return NaN
  const number = Number(text)
  if (text === '' || !isFinite(number)) return text
  // A long whole number is often an ID, which other digits would make wrong
  const isExact =
    Number.isSafeInteger(number) ||
    !/^(?:[-+]?\d+|0[xob].*)$/i.test(text) ||
    isSameWhole(text, number)
  return isExact ? number : text
}

/** What is not read here, though it can be valid: anchors, tags, and lists as keys */
const NOT_READ = Symbol('not read')

/** What is no valid YAML */
const BROKEN = Symbol('broken')

/** Reads one text in quotes, or list or object in brackets, from `at` to its end */
class FlowReader {
  private depth = 0

  /** `indent` is that of the line with the key. The lines after it have a larger one. */
  constructor(
    private readonly source: string,
    public at: number,
    private readonly indent: number
  ) {}

  private collection(): unknown {
    if (++this.depth > MAX_YAML_DEPTH) throw NOT_READ
    const close = this.source[this.at++] === '{' ? '}' : ']'
    const list: unknown[] = []
    const object: Record<string, unknown> = {}
    this.skipSpace()
    while (this.source[this.at] !== close) {
      const { key, value } = this.node()
      this.skipSpace()
      const isPair = this.source[this.at] === ':'
      if (isPair || close === '}') {
        // A key that sets the prototype stays a text, with all around it
        if (key === undefined || key === '__proto__') throw NOT_READ
        const target = close === '}' ? object : {}
        target[key] = isPair ? this.valueOfPair() : null
        if (target !== object) list.push(target)
      } else {
        list.push(value)
      }
      this.skipSpace()
      if (this.source[this.at] === ',') {
        this.at++
        this.skipSpace()
      } else if (this.source[this.at] !== close) {
        throw BROKEN
      }
    }
    this.at++
    this.depth--
    return close === '}' ? object : list
  }

  private valueOfPair(): unknown {
    this.at++
    this.skipSpace()
    return /[,\]}]/.test(this.source[this.at] ?? '') ? null : this.node().value
  }

  /** A value, and its text if it can be a key */
  node(): { key?: string; value: unknown } {
    const first = this.source[this.at]
    if (first === '[' || first === '{') return { value: this.collection() }
    if (first === '"' || first === "'") {
      const quoted = readQuoted(this.source, this.at)
      if (!quoted) throw BROKEN
      for (; this.at < quoted.end; this.at++) this.checkLine()
      return { key: quoted.value, value: quoted.value }
    }
    const start = this.at
    while (!this.endsPlain(start)) {
      this.checkLine()
      this.at++
    }
    const text = fold(this.source.slice(start, this.at).trim())
    if (/^(?:[&*!]|\?(?:\s|$))/.test(text)) throw NOT_READ
    if (!text || /^(?:[|>%@`#]|[-:](?:\s|$))/.test(text)) throw BROKEN
    return { key: text, value: text === 'null' || text === '~' ? null : plainValue(text) }
  }

  /** Whether a text without quotes that began at `start` ends here */
  private endsPlain(start: number): boolean {
    const char = this.source[this.at]
    if (char === undefined || /[,[\]{}]/.test(char)) return true
    if (char === ':') return /[\s,[\]{}]/.test(this.source[this.at + 1] ?? ' ')
    return char === '#' && this.at > start && /\s/.test(this.source[this.at - 1]!)
  }

  private skipSpace(): void {
    for (; ; this.at++) {
      const char = this.source[this.at]
      if (char === '#' && /\s/.test(this.source[this.at - 1]!)) {
        const end = this.source.indexOf('\n', this.at)
        this.at = end < 0 ? this.source.length : end
      } else if (char === undefined || !/\s/.test(char)) {
        return
      }
      this.checkLine()
    }
  }

  /** At a line break, stops if the next line belongs to what is around the brackets */
  private checkLine(): void {
    if (this.source[this.at] !== '\n') return
    let next = this.at + 1
    while (/[^\S\n]/.test(this.source[next] ?? '')) next++
    if (next - this.at - 1 <= this.indent && !/[\n#\]}]/.test(this.source[next] ?? '\n')) {
      throw BROKEN
    }
  }
}

/** The text of a list or object that is not read, without the comment behind it */
function textOfFlow(
  source: string,
  start: number,
  indent: number
): { value: string; end: number } | undefined {
  let valueEnd: number | undefined
  let end = start
  for (let at = start; at <= source.length; at = end + 1) {
    const lineEnd = source.indexOf('\n', at)
    const line = source.slice(at, lineEnd < 0 ? source.length : lineEnd)
    const first = line.search(/\S/)
    if (at > start && first >= 0 && first <= indent && !/[#\]}]/.test(line[first]!)) break
    end = at + line.length
    const comment = line.search(/(?:^|\s)#/)
    const text = (comment < 0 ? line : line.slice(0, comment)).trimEnd()
    // A `#` can also be in quotes
    const closed = [text, line.trimEnd()].find((part) => /[\]}]$/.test(part))
    if (closed !== undefined) valueEnd = at + closed.length
    else if (text) valueEnd = undefined
    if (at === start && closed !== undefined) break
  }
  return valueEnd === undefined ? undefined : { value: source.slice(start, valueEnd), end }
}

/**
 * Reads the text in quotes, or the list or object in brackets, at `start`, with a comment behind it.
 *
 * @returns Undefined if it is broken. One with a form of YAML that is not read here is a text.
 *   `end` is the end of the last line.
 */
export function readFlow(
  source: string,
  start: number,
  indent: number
): { value: unknown; end: number } | undefined {
  const reader = new FlowReader(source, start, indent)
  try {
    const { value } = reader.node()
    const lineEnd = source.indexOf('\n', reader.at)
    const end = lineEnd < 0 ? source.length : lineEnd
    return /^\s*(?:$|(?<=\s)#)/.test(source.slice(reader.at, end)) ? { value, end } : undefined
  } catch (error) {
    if (error === BROKEN) return undefined
    if (error === NOT_READ) return textOfFlow(source, start, indent)
    throw error
  }
}
