/** Reads the top-level statements of code, without a parser. */

/** A top-level statement of a code chunk, by position */
interface Statement {
  text: string
  start: number
  end: number
}

/** Characters after which a line break does not end a statement */
const CONTINUES_AFTER = new Set([...'=,.+-*/%&|^<>?:([{!~'])
/** Characters before which a line break does not end a statement */
const CONTINUES_BEFORE = new Set([...'.?:+-*/%&|^<>=,)]}'])

/**
 * Split code into its top-level statements: at `;` and at line breaks outside
 * brackets, strings, template literals and comments, unless the break sits
 * inside an expression (after or before an operator, a comma, a dot).
 * Heuristic, not a parser - regular expression literals are not tracked.
 */
export function splitStatements(code: string): Statement[] {
  const statements: Statement[] = []
  let start = 0
  let depth = 0
  let i = 0
  const push = (end: number): void => {
    const text = code.slice(start, end)
    if (text.trim()) statements.push({ text, start, end })
    start = end + 1
  }
  const skipString = (quote: string): void => {
    for (i++; i < code.length && code[i] !== quote; i++) if (code[i] === '\\') i++
  }
  const skipTemplate = (): void => {
    for (i++; i < code.length && code[i] !== '`'; i++) {
      if (code[i] === '\\') i++
      else if (code[i] === '$' && code[i + 1] === '{') {
        let inner = 1
        for (i += 2; i < code.length && inner > 0; i++) {
          const c = code[i]
          if (c === '{') inner++
          else if (c === '}') inner--
          else if (c === '`') skipTemplate()
          else if (c === "'" || c === '"') skipString(c)
        }
        i--
      }
    }
  }
  // These only move forward, so that many blank lines are not read again for each of them
  /** After the last character before `i` that is not blank */
  let textEnd = 0
  let looked = 0
  /** The first character after `i` that is not blank */
  let nextText = 0
  const isBlank = (at: number) => /\s/.test(code[at]!)
  for (; i < code.length; i++) {
    const c = code[i]!
    if (c === "'" || c === '"') skipString(c)
    else if (c === '`') skipTemplate()
    else if (c === '/' && code[i + 1] === '/') {
      while (i < code.length && code[i] !== '\n') i++
      i--
    } else if (c === '/' && code[i + 1] === '*') {
      const close = code.indexOf('*/', i + 2)
      i = close === -1 ? code.length : close + 1
    } else if (c === '(' || c === '[' || c === '{') depth++
    else if (c === ')' || c === ']' || c === '}') depth = Math.max(0, depth - 1)
    else if (depth === 0 && c === ';') push(i)
    else if (depth === 0 && c === '\n') {
      for (; looked < i; looked++) if (!isBlank(looked)) textEnd = looked + 1
      nextText = Math.max(nextText, i + 1)
      while (nextText < code.length && isBlank(nextText)) nextText++
      const before = code.slice(Math.max(start, textEnd - 2), Math.max(start, textEnd))
      const after = code.slice(nextText, nextText + 2)
      const isStep = (text: string) => text === '++' || text === '--'
      const continues =
        (CONTINUES_AFTER.has(before.slice(-1)) && !isStep(before)) ||
        (CONTINUES_BEFORE.has(after.slice(0, 1)) && !isStep(after))
      if (!continues) push(i)
    }
  }
  push(code.length)
  return statements
}

const IDENTIFIER = /[A-Za-z_$][\w$]*/g

/** The identifiers a binding pattern declares: `a`, `{ a, b: c = 1, ...rest }`, `[x, , y]` */
function patternNames(pattern: string): string[] {
  const withoutDefaults = pattern.replace(/=\s*[^,}\]]+/g, '')
  const withoutKeys = withoutDefaults.replace(/[A-Za-z_$][\w$]*(\s*:)?/g, (name, colon) =>
    colon ? '' : name
  )
  return [...withoutKeys.matchAll(IDENTIFIER)].map((match) => match[0])
}

/**
 * The binding pattern of a `const` / `let` / `var` statement: what sits
 * between the keyword and the first `=` outside brackets (a default value
 * inside a destructuring pattern has its own `=`), or the whole rest for a
 * bare `let x`.
 */
function declaratorPattern(statement: string): string | null {
  const keyword = statement.match(/^(?:const|let|var)\s+/)
  if (!keyword) return null
  let depth = 0
  for (let i = keyword[0].length; i < statement.length; i++) {
    const c = statement[i]
    if (c === '(' || c === '[' || c === '{') depth++
    else if (c === ')' || c === ']' || c === '}') depth--
    else if (c === '=' && depth === 0) return statement.slice(keyword[0].length, i)
  }
  return statement.slice(keyword[0].length)
}

/**
 * The names a code chunk declares at its top level: `const` / `let` / `var`
 * declarators (the first, destructuring included), function and class
 * declarations. Nothing inside a block or a function body counts.
 */
export function declaredNames(code: string): string[] {
  const names = new Set<string>()
  for (const { text } of splitStatements(code)) {
    const statement = text.trim().replace(/^export\s+/, '')
    const pattern = declaratorPattern(statement)
    if (pattern !== null) {
      for (const name of patternNames(pattern)) names.add(name)
      continue
    }
    const callable = statement.match(/^(?:async\s+)?function\s*(?:\*\s*)?([A-Za-z_$][\w$]*)/)
    if (callable?.[1]) {
      names.add(callable[1])
      continue
    }
    const klass = statement.match(/^class\s+([A-Za-z_$][\w$]*)/)
    if (klass?.[1]) names.add(klass[1])
  }
  return [...names]
}
