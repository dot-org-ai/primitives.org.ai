/**
 * The condition language of `evaluateCondition`: a fixed grammar, so a condition can only compare
 * the values it is given. Nothing here compiles or calls code.
 *
 *   or         := and ('||' and)*
 *   and        := comparison ('&&' comparison)*
 *   comparison := operand (('===' | '!==' | '==' | '!=' | '>=' | '<=' | '>' | '<') operand)?
 *   operand    := '!' operand | '(' or ')' | literal | field | '{{' field '}}'
 *   literal    := number | string | 'true' | 'false' | 'null' | 'undefined'
 *   field      := name ('.' name)*
 */

type Context = Record<string, unknown>
type Expression = (context: Context) => unknown

const TOKEN =
  /\s*(?:(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?(?![\w$.]))|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)|([!=]==?|[<>]=?|&&|\|\||\{\{|\}\}|[!()-]))/y

const LITERALS = new Map<string, unknown>([
  ['true', true],
  ['false', false],
  ['null', null],
  ['undefined', undefined],
])
const ESCAPES = new Map([
  ['n', '\n'],
  ['r', '\r'],
  ['t', '\t'],
])
const BLOCKED_NAMES = new Set(['__proto__', 'constructor', 'prototype'])
const MAX_DEPTH = 100

/** Thrown while evaluating when a field's parent does not exist, so there is nothing to compare. */
class MissingField extends Error {}

/** Read a dotted path through own properties. `found` is false when a parent is missing. */
export function readField(context: Context, path: string): { found: boolean; value?: unknown } {
  const own = (target: unknown, key: string) =>
    target !== null && target !== undefined && Object.prototype.hasOwnProperty.call(target, key)
  if (own(context, path)) return { found: true, value: context[path] }

  const names = path.split('.')
  if (names.some((name) => BLOCKED_NAMES.has(name))) return { found: false }
  let value: unknown = context
  for (const [index, name] of names.entries()) {
    if (own(value, name)) {
      value = (value as Context)[name]
    } else if (index > 0 && index === names.length - 1 && value !== null && value !== undefined) {
      return { found: true, value: undefined }
    } else {
      return { found: false }
    }
  }
  return { found: true, value }
}

function compare(operator: string, left: unknown, right: unknown): boolean {
  const isObject = (value: unknown) => typeof value === 'object' && value !== null
  if (isObject(left) || isObject(right)) {
    // Coercing an object would call its toString or valueOf.
    if (operator === '===' || operator === '==') return left === right
    if (operator === '!==' || operator === '!=') return left !== right
    return false
  }
  switch (operator) {
    case '===':
      return left === right
    case '!==':
      return left !== right
    case '==':
      return left == right
    case '!=':
      return left != right
    case '>=':
      return (left as number) >= (right as number)
    case '<=':
      return (left as number) <= (right as number)
    case '>':
      return (left as number) > (right as number)
    default:
      return (left as number) < (right as number)
  }
}

/** Parse a whole condition. Throws `SyntaxError` for anything outside the grammar. */
function parseCondition(condition: string): Expression {
  const fail = (reason: string): never => {
    throw new SyntaxError(`Invalid condition: ${reason}`)
  }
  if (typeof condition !== 'string') fail('it must be a string')

  const tokens: { kind: 'number' | 'string' | 'name' | 'symbol'; text: string }[] = []
  const end = condition.trimEnd().length
  TOKEN.lastIndex = 0
  for (let at = 0; at < end; at = TOKEN.lastIndex) {
    const match = TOKEN.exec(condition)
    if (!match) return fail(`unexpected text at position ${at}`)
    const [, number, string, name, symbol] = match
    if (number !== undefined) tokens.push({ kind: 'number', text: number })
    else if (string !== undefined) tokens.push({ kind: 'string', text: string })
    else if (name !== undefined) tokens.push({ kind: 'name', text: name })
    else tokens.push({ kind: 'symbol', text: symbol ?? '' })
  }

  let position = 0
  let depth = 0
  const accept = (...symbols: string[]): string | undefined => {
    const token = tokens[position]
    if (token?.kind !== 'symbol' || !symbols.includes(token.text)) return undefined
    position++
    return token.text
  }
  const expect = (symbol: string) => {
    if (!accept(symbol)) fail(`expected ${symbol}`)
  }

  const field = (path: string): Expression => {
    const blocked = path.split('.').find((name) => BLOCKED_NAMES.has(name))
    if (blocked) fail(`the field name ${blocked} is not allowed`)
    return (context) => {
      const { found, value } = readField(context, path)
      if (!found) throw new MissingField(path)
      if (typeof value === 'function' || typeof value === 'symbol') return undefined
      if (value instanceof Date) return value.toJSON()
      return value
    }
  }

  const numeric = (text: string): number => {
    if (/^0\d/.test(text)) fail('a number cannot start with 0')
    return Number(text)
  }

  const operand = (): Expression => {
    if (++depth > MAX_DEPTH) fail(`it nests more than ${MAX_DEPTH} levels`)
    const parsed = parseOperand()
    depth--
    return parsed
  }

  const parseOperand = (): Expression => {
    if (accept('!')) {
      const inner = operand()
      return (context) => !inner(context)
    }
    if (accept('(')) {
      const inner = or()
      expect(')')
      return inner
    }
    if (accept('{{')) {
      const token = tokens[position++]
      if (token?.kind !== 'name') return fail('expected a field name inside {{ }}')
      expect('}}')
      return field(token.text)
    }
    const negative = accept('-') !== undefined
    const token = tokens[position++]
    if (token?.kind === 'number') {
      const value = numeric(token.text)
      return () => (negative ? -value : value)
    }
    if (negative) return fail('expected a number after -')
    if (token?.kind === 'string') {
      const value = token.text.slice(1, -1).replace(/\\(.)/gs, (_, character: string) => {
        if (/["'\\]/.test(character)) return character
        return ESCAPES.get(character) ?? fail(`unsupported escape \\${character}`)
      })
      return () => value
    }
    if (token?.kind === 'name') {
      if (LITERALS.has(token.text)) {
        const value = LITERALS.get(token.text)
        return () => value
      }
      return field(token.text)
    }
    return fail(token ? `unexpected ${token.text}` : 'it ends too early')
  }

  const comparison = (): Expression => {
    const left = operand()
    const operator = accept('===', '!==', '==', '!=', '>=', '<=', '>', '<')
    if (!operator) return left
    const right = operand()
    return (context) => compare(operator, left(context), right(context))
  }

  const and = (): Expression => {
    const terms = [comparison()]
    while (accept('&&')) terms.push(comparison())
    if (terms.length === 1) return terms[0] as Expression
    return (context) => terms.every((term) => Boolean(term(context)))
  }

  const or = (): Expression => {
    const terms = [and()]
    while (accept('||')) terms.push(and())
    if (terms.length === 1) return terms[0] as Expression
    return (context) => terms.some((term) => Boolean(term(context)))
  }

  const expression = or()
  const extra = tokens[position]
  if (extra) fail(`unexpected ${extra.text}`)
  return expression
}

/**
 * Evaluate a condition. A field whose parent is missing makes the condition false, unless `&&` or
 * `||` has already settled the result.
 */
export function runCondition(condition: string, context: Context): boolean {
  const expression = parseCondition(condition)
  try {
    return Boolean(expression(context))
  } catch (error) {
    if (error instanceof MissingField) return false
    throw error
  }
}
