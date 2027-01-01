/**
 * Gives a script the value of its last line, as in Node with version 2.4.
 *
 * A missing value is acceptable, a changed program never is. So this adds `return` only where it is
 * certain that an expression statement begins, and leaves the script alone in any doubt.
 */

type Kind = 'word' | 'property' | 'number' | 'string' | 'template' | 'regex' | 'punctuator'

/** A token outside of all brackets. Of brackets, only the outer ones are tokens. */
interface Token {
  kind: Kind
  text: string
  start: number
  end: number
  /** For a closing bracket: what comes before the opening one */
  owner?: Token | undefined
}

const words = (text: string): Set<string> => new Set(text.split(' '))

/** Words before which a statement cannot end, or that could be such a word in some place */
const OPEN = words(
  'abstract accessor as async await break case catch class const continue debugger declare default ' +
    'delete do else enum export extends finally for from function get if implements import in ' +
    'instanceof interface is keyof let module namespace new of out package private protected ' +
    'public readonly return satisfies set static switch throw try type typeof using var void ' +
    'while with yield'
)
/** Words in `OPEN` with which an expression can begin */
const PREFIX = words('await delete new typeof void')
/** Words after which a slash begins a regular expression */
const BEFORE_REGEX = words(
  'await case delete do else in instanceof new return throw typeof void yield'
)
/** Words before a bracket that is the head of a statement and not a call */
const HEADS = words('await catch for function if switch while with')
const LOOPS_AND_CONDITIONS = words('for if while with')

const LINE_BREAK = /[\n\r\u2028\u2029]/
const BLANK = /\s/
const WORD_START = /[\p{ID_Start}$_]/u
const WORD = /[\p{ID_Continue}$\u200c\u200d]+/uy
const NUMBER = /0[xob][\da-f_]+n?|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:e[+-]?\d[\d_]*)?n?/iy
const PUNCTUATOR = /\+\+|--|=>|\.\.\.|\?\.(?!\d)|[;:,.?!~+\-*%&|^<>=]/y
const CLOSING: Record<string, string> = { '(': ')', '[': ']', '{': '}' }

interface Scan {
  tokens: Token[]
  /** Where the first `if`, `for`, `while` or `with` is, at any depth */
  firstHead: number
}

/** The tokens of a script, or null when there is any doubt about one of them */
function scan(code: string): Scan | null {
  const tokens: Token[] = []
  const open: { closing: string; token: Token; owner: Token | undefined }[] = []
  let firstHead = Infinity
  let previous: Token | undefined
  /** The token before `previous` */
  let earlier: Token | undefined
  let i = 0

  const add = (kind: Kind, start: number, end: number, owner?: Token): Token => {
    const token: Token = { kind, text: code.slice(start, end), start, end, owner }
    earlier = previous
    previous = token
    i = end
    return token
  }
  const match = (pattern: RegExp): number => {
    pattern.lastIndex = i
    return pattern.test(code) ? pattern.lastIndex : -1
  }
  /** From inside a template to after its end, or after `${`. -1 if it has no end. */
  const templatePart = (from: number): number => {
    for (let at = from; at < code.length; at++) {
      if (code[at] === '\\') at++
      else if (code[at] === '`') return at + 1
      else if (code[at] === '$' && code[at + 1] === '{') return at + 2
    }
    return -1
  }
  const stringEnd = (quote: string): number => {
    for (let at = i + 1; at < code.length; at++) {
      const c = code[at]
      if (c === quote) return at + 1
      if (c === '\\') at += code[at + 1] === '\r' && code[at + 2] === '\n' ? 2 : 1
      else if (c === '\n' || c === '\r') return -1
    }
    return -1
  }
  const regexEnd = (): number => {
    let inClass = false
    for (let at = i + 1; at < code.length; at++) {
      const c = code[at]!
      if (c === '\\') at++
      if (LINE_BREAK.test(code[at] ?? '\n')) return -1
      if (c === '[') inClass = true
      else if (c === ']') inClass = false
      else if (c === '/' && !inClass) {
        i = at + 1
        return Math.max(i, match(WORD))
      }
    }
    return -1
  }
  /** What a slash is after `previous`, or null if that depends on more than the token */
  const slash = (): 'regex' | 'division' | null => {
    if (!previous) return 'regex'
    const { kind, text, owner } = previous
    if (kind === 'word') {
      if (BEFORE_REGEX.has(text)) return 'regex'
      return OPEN.has(text) ? null : 'division'
    }
    if (kind !== 'punctuator') return 'division'
    if (text === ')') {
      return owner?.kind === 'word' && HEADS.has(owner.text) ? null : 'division'
    }
    if (text === ']') return 'division'
    return text === '}' || text === '++' || text === '--' ? null : 'regex'
  }

  while (i < code.length) {
    const c = code[i]!
    const start = i
    let token: Token | undefined
    if (BLANK.test(c)) {
      i++
      continue
    }
    if (c === '/' && code[i + 1] === '/') {
      while (i < code.length && !LINE_BREAK.test(code[i]!)) i++
      continue
    }
    if (c === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2)
      if (end === -1) return null
      i = end + 2
      continue
    }
    if (c === '"' || c === "'") {
      const end = stringEnd(c)
      if (end === -1) return null
      token = add('string', start, end)
    } else if (c === '`' || (c === '}' && open.at(-1)?.closing === '`')) {
      const end = templatePart(i + 1)
      if (end === -1) return null
      if (c === '`') token = add('template', start, end)
      else {
        // The next part of a template: all of it is one token
        token = open.pop()!.token
        token.end = end
        previous = token
        earlier = undefined
        i = end
      }
      if (code[end - 1] === '{') {
        if (open.length === 0) tokens.push(token)
        open.push({ closing: '`', token, owner: undefined })
        // Inside, an expression begins
        previous = undefined
        continue
      }
      if (c === '}') continue
    } else if (c === '/') {
      const kind = slash()
      if (kind === null) return null
      const end = kind === 'regex' ? regexEnd() : i + 1
      if (end === -1) return null
      token = add(kind === 'regex' ? 'regex' : 'punctuator', start, end)
    } else if (CLOSING[c]) {
      // `function f (` has the same meaning as `function (`
      const isFunction = previous?.kind === 'word' && earlier?.text === 'function'
      const owner = isFunction ? earlier : previous
      token = add('punctuator', start, i + 1)
      if (open.length === 0) tokens.push(token)
      open.push({ closing: CLOSING[c]!, token, owner })
      continue
    } else if (c === ')' || c === ']' || c === '}') {
      const last = open.pop()
      if (last?.closing !== c) return null
      token = add('punctuator', start, i + 1, last.owner)
    } else if (WORD_START.test(String.fromCodePoint(code.codePointAt(i)!))) {
      const kind = previous && /^\??\.$/.test(previous.text) ? 'property' : 'word'
      const end = match(WORD)
      if (end === -1) return null
      token = add(kind, start, end)
      if (LOOPS_AND_CONDITIONS.has(token.text) && kind === 'word') {
        firstHead = Math.min(firstHead, start)
      }
    } else if (/\d/.test(c) || (c === '.' && /\d/.test(code[i + 1] ?? ''))) {
      const end = match(NUMBER)
      if (end === -1 || /[\w$\\]/.test(code[end] ?? '')) return null
      token = add('number', start, end)
    } else {
      const end = match(PUNCTUATOR)
      if (end === -1) return null
      token = add('punctuator', start, end)
    }
    if (open.length === 0) tokens.push(token)
  }
  return open.length === 0 ? { tokens, firstHead } : null
}

/** Whether a line break after the token ends a statement, if a word or a value follows */
function canEnd({ kind, text, owner }: Token): boolean {
  if (kind === 'word') return !OPEN.has(text)
  if (kind !== 'punctuator') return true
  if (text === ')') return !(owner?.kind === 'word' && HEADS.has(owner.text))
  return text === ']' || text === '}'
}

/**
 * The script with `return` before its last line, or null if that is not certain to be one whole
 * expression statement of its own.
 */
export function returnLastLine(script: string): string | null {
  if (/\breturn\b/.test(script)) return null
  const scanned = scan(script)
  if (!scanned) return null
  const { tokens, firstHead } = scanned
  if (tokens.at(-1)?.text === ';') tokens.pop()
  const end = tokens.at(-1)?.end
  if (end === undefined) return null

  let lineStart = end
  while (lineStart > 0 && !LINE_BREAK.test(script[lineStart - 1]!)) lineStart--
  const index = tokens.findIndex(({ start }) => start >= lineStart)
  const first = tokens[index]
  if (!first || tokens.slice(index).some(({ text }) => text === ';')) return null

  // Does it begin an expression?
  const second = tokens[index + 1]
  if (first.kind === 'word') {
    if (OPEN.has(first.text) && !PREFIX.has(first.text)) return null
    if (second?.text === ':') return null
    // Such as `type A = 1`, and `await using a = b`
    if (second?.kind === 'word' && !/^(?:in|instanceof)$/.test(second.text)) {
      if (!PREFIX.has(first.text)) return null
      if (OPEN.has(second.text) && !PREFIX.has(second.text)) return null
    }
  } else if (first.kind === 'punctuator' && !/^(?:[([!~+-]|\+\+|--)$/.test(first.text)) {
    return null
  }

  const before = tokens[index - 1]
  if (before && before.text !== ';') {
    // The line break must end the statement before, so that must be whole, and this line must not
    // be able to go on with it
    if (!LINE_BREAK.test(script.slice(before.end, first.start)) || !canEnd(before)) return null
    if (before.text === ')' && firstHead < before.start) return null
    const startsAnew =
      /^(?:word|number|string)$/.test(first.kind) ||
      (first.text === '!' && script[first.end] !== '=') ||
      first.text === '~'
    if (!startsAnew) return null
  }
  return `${script.slice(0, first.start)}return ${script.slice(first.start)}`
}
