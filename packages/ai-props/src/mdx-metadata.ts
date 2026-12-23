/**
 * Reads the `metadata` export from MDX text without running it
 *
 * MDX can be written by a model or a user, so its text is only ever read as data. The value of
 * `metadata` must be a data literal, and anything else is a parse error.
 *
 * @packageDocumentation
 */

import { Strings } from './literals.js'
import { createParseError } from './mdx-utils.js'

/** Limits recursion, so hostile input gives a parse error and not a stack overflow */
const MAX_DEPTH = 100

const SPACE = /(?:\s|\/\/[^\n\r\u2028\u2029]*|\/\*[\s\S]*?\*\/)+/y
const IDENTIFIER = /[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*/uy
const NUMBER =
  /(?:0[xX][\da-fA-F]+(?:_[\da-fA-F]+)*|0[oO][0-7]+(?:_[0-7]+)*|0[bB][01]+(?:_[01]+)*|(?:(?:0|[1-9]\d*(?:_\d+)*)(?:\.(?:\d+(?:_\d+)*)?)?|\.\d+(?:_\d+)*)(?:[eE][+-]?\d+(?:_\d+)*)?)(?![\p{ID_Continue}$])/uy
const ESCAPE = /\\(?:x([\da-fA-F]{2})|u([\da-fA-F]{4})|u\{([\da-fA-F]+)\}|(\r\n|[^xu1-9]))/uy
const SIMPLE_ESCAPES: Record<string, string> = {
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
  v: '\v',
  '0': '\0',
  '\n': '',
  '\r': '',
  '\r\n': '',
  '\u2028': '',
  '\u2029': '',
}

class LiteralReader {
  constructor(private readonly source: string, public position: number) {}

  fail(message: string, position = this.position): never {
    throw createParseError(`Invalid metadata export: ${message}`, this.source, position)
  }

  /** Match a sticky pattern at the current position and move past it */
  private take(pattern: RegExp): RegExpExecArray | null {
    pattern.lastIndex = this.position
    const match = pattern.exec(this.source)
    if (match) this.position = pattern.lastIndex
    return match
  }

  private peek(): string {
    return this.source[this.position] ?? ''
  }

  private accept(char: string): boolean {
    if (this.peek() !== char) return false
    this.position++
    return true
  }

  /** Describe the text at the current position for an error message */
  private found(): string {
    if (this.position >= this.source.length) return 'the end of the text'
    const text = this.source.slice(this.position, this.position + 30).split(/[\r\n]/)[0]
    return text ? `\`${text}\`` : 'a line break'
  }

  skipSpace(): void {
    this.take(SPACE)
    if (this.source.startsWith('/*', this.position)) this.fail('unterminated comment')
  }

  object(depth = 0): Record<string, unknown> {
    if (!this.accept('{')) this.fail(`expected an object literal but found ${this.found()}`)
    const result: Record<string, unknown> = {}

    for (;;) {
      this.skipSpace()
      if (this.accept('}')) return result

      const keyPosition = this.position
      const key = this.key()
      // In JavaScript this key sets the prototype. As plain data it would still do so in any
      // caller that copies the object by assignment.
      if (key === '__proto__') this.fail('the key `__proto__` is not allowed', keyPosition)
      this.skipSpace()
      if (!this.accept(':')) this.fail(`expected \`:\` after a key but found ${this.found()}`)

      result[key] = this.value(depth + 1)
      if (!this.accept(',') && this.peek() !== '}') {
        this.fail(`expected \`,\` or \`}\` but found ${this.found()}`)
      }
    }
  }

  private array(depth: number): unknown[] {
    this.position++
    const result: unknown[] = []

    for (;;) {
      this.skipSpace()
      if (this.accept(']')) return result

      result.push(this.value(depth + 1))
      if (!this.accept(',') && this.peek() !== ']') {
        this.fail(`expected \`,\` or \`]\` but found ${this.found()}`)
      }
    }
  }

  private key(): string {
    const char = this.peek()
    if (char === '"' || char === "'") return this.string(char)
    const identifier = this.take(IDENTIFIER)
    if (identifier) return identifier[0]
    const number = this.take(NUMBER)
    if (number) return String(toNumber(number[0]))
    return this.fail(`expected a key but found ${this.found()}`)
  }

  /** Read a value and the space on both sides of it */
  private value(depth: number): unknown {
    if (depth > MAX_DEPTH) this.fail(`nested more than ${MAX_DEPTH} levels deep`)
    this.skipSpace()
    const value = this.literal(depth)
    this.skipSpace()
    return value
  }

  private literal(depth: number): unknown {
    const char = this.peek()
    if (char === '{') return this.object(depth)
    if (char === '[') return this.array(depth)
    if (char === '"' || char === "'" || char === '`') return this.string(char)

    const start = this.position
    const identifier = this.take(IDENTIFIER)
    if (identifier?.[0] === 'true') return true
    if (identifier?.[0] === 'false') return false
    if (identifier?.[0] === 'null') return null
    this.position = start

    const sign = this.accept('-') ? -1 : 1
    if (sign === 1) this.accept('+')
    const number = this.take(NUMBER)
    if (number) return sign * toNumber(number[0])
    this.position = start
    return this.fail(`expected a literal value but found ${this.found()}`)
  }

  private string(quote: string): string {
    const start = this.position++
    let result = ''

    for (;;) {
      const char = this.peek()
      if (char === quote) {
        this.position++
        return result
      }
      if (char === '' || (quote !== '`' && (char === '\n' || char === '\r'))) {
        this.fail('unterminated string', start)
      }
      if (quote === '`' && this.source.startsWith('${', this.position)) {
        this.fail('template literals cannot contain `${}` substitutions')
      }
      if (char === '\\') {
        result += this.escape()
      } else {
        // A template literal reads every line ending as \n
        this.position += this.source.startsWith('\r\n', this.position) ? 2 : 1
        result += char === '\r' ? '\n' : char
      }
    }
  }

  private escape(): string {
    const start = this.position
    const match = this.take(ESCAPE)
    if (!match) return this.fail(`invalid escape ${this.found()}`)
    const hex = match[1] ?? match[2] ?? match[3]
    if (hex !== undefined) {
      const code = parseInt(hex, 16)
      if (code > 0x10ffff) this.fail('invalid Unicode escape', start)
      return String.fromCodePoint(code)
    }
    const char = match[4]!
    if (char === '0' && /\d/.test(this.peek())) this.fail('octal escapes are not allowed', start)
    return SIMPLE_ESCAPES[char] ?? char
  }
}

function toNumber(text: string): number {
  return Number(text.replace(/_/g, ''))
}

/** Replace matches with spaces, so that positions in the text stay the same */
function blank(text: string, pattern: RegExp): string {
  return text.replace(pattern, (match) => match.replace(/[^\n]/g, ' '))
}

const FRONTMATTER = /^---\r?\n[\s\S]*?\n---(?=\r?\n|$)/

/**
 * Blank out the parts of MDX that hold neither exports nor expressions
 *
 * Covers frontmatter, fenced code and comments. The text is scanned once from start to end, so
 * hostile input cannot make this slow. As in CommonMark, a fence that never closes runs to the
 * end of the text.
 */
export function blankNonCode(mdx: string): string {
  const text = blank(mdx, FRONTMATTER)
  const opener = /^[ \t]*(?:(`{3,})[^`\n]*|(~{3,})[^\n]*)$|\{\s*\/\*|<!--/gm
  let result = ''
  let position = 0
  const unclosed = new Set<string>()

  for (let match = opener.exec(text); match; match = opener.exec(text)) {
    const fence = match[1] ?? match[2]
    let end: number
    if (fence) {
      const close = new RegExp(`^[ \\t]*${fence[0]}{${fence.length},}[ \\t]*\\r?$`, 'gm')
      close.lastIndex = opener.lastIndex
      end = close.test(text) ? close.lastIndex : text.length
    } else {
      const close = match[0] === '<!--' ? '-->' : '*/'
      const index = unclosed.has(close) ? -1 : text.indexOf(close, opener.lastIndex)
      if (index === -1) {
        // Without an end this is prose, and so is every later opener of the same kind
        unclosed.add(close)
        continue
      }
      end = index + close.length
    }
    // Keep the brace of `{/* ... */}`, so that the braces still pair up
    const start = match[0].startsWith('{') ? match.index + 1 : match.index
    result += text.slice(position, start) + blank(text.slice(start, end), /[^\n]+/g)
    position = opener.lastIndex = end
  }
  return result + text.slice(position)
}

/**
 * Read `export const metadata = { ... }` and remove it from the MDX
 *
 * Exports with other names are left in place and not read.
 *
 * @param mdx - MDX content string
 * @returns The metadata, if there is any, and the MDX without that export
 * @throws MDXParseError if the value is not an object made of literals
 */
export function extractMetadata(mdx: string): {
  metadata?: Record<string, unknown>
  rest: string
} {
  const match = /^[ \t]*export\s+(?:const|let|var)\s+metadata\s*(?=[=:])/m.exec(blankNonCode(mdx))
  if (!match) return { rest: mdx }

  const reader = new LiteralReader(mdx, match.index + match[0].length)
  if (mdx[reader.position] === ':') reader.fail('type annotations are not supported')
  reader.position++
  reader.skipSpace()
  const metadata = reader.object()

  const end = /[ \t]*(?:;[ \t]*)?(?:\/\/[^\n]*|\/\*[^\n]*?\*\/[ \t]*)?(?:\r?\n|$)/y
  end.lastIndex = reader.position
  if (!end.test(mdx)) reader.fail('expected nothing after the object')
  return { metadata, rest: mdx.slice(0, match.index) + mdx.slice(end.lastIndex) }
}

/**
 * Replace each code span with blanks. As many backticks as it starts with end it, in the same paragraph.
 * If no such run follows, a shorter part of the first run can start one.
 */
function blankCodeSpans(text: string): string {
  const runs = [...text.matchAll(/`+/g)].map(({ index, 0: { length } }) => ({ index, length }))
  /** The places of the runs of each length, and the first of them that is still ahead */
  const byLength = new Map<number, { places: number[]; next: number }>()
  for (const { index, length } of runs) {
    const same = byLength.get(length) ?? { places: [], next: 0 }
    same.places.push(index)
    byLength.set(length, same)
  }
  const paragraphEnd = /\n(?=\s*\n)/g
  let paragraph = -1
  let result = ''
  let position = 0
  for (const { index, length } of runs) {
    if (index < position) continue
    const start = index + length
    if (paragraph < start) {
      paragraphEnd.lastIndex = start
      paragraph = paragraphEnd.exec(text)?.index ?? text.length
    }
    for (let size = length; size > 0; size--) {
      const same = byLength.get(size)
      if (!same) continue
      while (same.places[same.next]! <= start) same.next++
      const close = same.places[same.next]
      if (close === undefined || close > paragraph) continue
      const from = start - size
      result += text.slice(position, from) + blank(text.slice(from, close + size), /[^\n]+/g)
      position = close + size
      break
    }
  }
  return result + text.slice(position)
}

/**
 * Find a `throw Error` or `throw new Error` in an MDX expression
 *
 * Only code between braces counts. The same words in prose, code samples, comments and strings
 * are text.
 *
 * @param mdx - MDX content string
 * @returns Position of the `throw`, or undefined if there is none
 */
export function findThrowInExpression(mdx: string): number | undefined {
  const text = blankCodeSpans(blankNonCode(mdx))
  const token = /[{}"']|\bthrow\s+(?:new\s+)?Error\b|\/\*/g
  const strings = new Strings(text, /(?:"(?:[^"\\\n]|\\.)*|'(?:[^'\\\n]|\\.)*)((?:"|')?)/y)
  let depth = 0
  let found: number | undefined
  let commentsClose = true

  for (let match = token.exec(text); match; match = token.exec(text)) {
    const [value] = match
    if (value === '{') {
      depth++
    } else if (value === '}') {
      depth = Math.max(0, depth - 1)
      // A brace that never closes is prose, so wait for the end of the expression
      if (depth === 0 && found !== undefined) return found
    } else if (depth === 0) {
      // Quotes in prose are often apostrophes, so do not skip what is between them
      token.lastIndex = match.index + 1
    } else if (value === '"' || value === "'") {
      token.lastIndex = strings.endAt(match.index) ?? token.lastIndex
    } else if (value === '/*') {
      const end = commentsClose ? text.indexOf('*/', token.lastIndex) : -1
      if (end === -1) commentsClose = false
      else token.lastIndex = end + 2
    } else if (value.startsWith('throw')) {
      found ??= match.index
    }
  }
  return undefined
}
