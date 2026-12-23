/**
 * Finds and removes import and export statements in MDX text
 *
 * This reads just enough JavaScript to know where a statement ends. It never runs anything.
 *
 * @packageDocumentation
 */

import { RegularExpressions, Strings } from './literals.js'
import { blankNonCode } from './mdx-metadata.js'

const NAME = String.raw`[\p{ID_Start}$_][\p{ID_Continue}$]*`
/** Not a part of a longer name, before a pattern that would else try each part of it */
const WHOLE_NAME = String.raw`${NAME}(?![\p{ID_Continue}$])`
const FROM = String.raw`from\s*(?:"[^"\n]*"|'[^'\n]*')(?:\s*(?:with|assert)\s*\{[^{}]*\})?`
const END = String.raw`[ \t]*(?:;[ \t]*)?(?:\/\/[^\n]*)?\r?(?=\n|$)`

/** Imports and re-exports, which a pattern can match whole */
const WHOLE_STATEMENTS = [
  String.raw`import\s*(?:"[^"\n]*"|'[^'\n]*')${END}`,
  String.raw`import(?:\s+type\b(?!\s+from\b))?\s*(?:(?<!\w)${NAME}|(?<!\w)${NAME}\s*,\s*(?:\*\s*as\s+${NAME}|\{[^{}]*\})|\*\s*as\s+${NAME}|\{[^{}]*\})\s*${FROM}${END}`,
  String.raw`export\s*\*\s*(?:as\s+${NAME}\s*)?${FROM}${END}`,
  String.raw`export\s*(?:type\s*)?\{[^{}]*\}\s*(?:${FROM})?${END}`,
].map((source) => new RegExp(source, 'uy'))

/** Declarations that end with the brace that closes their body */
const BLOCK_DECLARATION = new RegExp(
  String.raw`export\s+(?:default\s+)?(?:(?:async\s+)?function\b\s*(?:\*\s*)?(?:${NAME}\s*)?[(<]|(?:abstract\s+)?class\b(?:\s+(?!extends\b)${NAME})?(?:\s+extends\s(?:[^{\n]*[^\s{])?)?\s*\{|(?:interface|enum)\s+${WHOLE_NAME}[^{\n]*\{)`,
  'uy'
)

/** Declarations that end where their expression ends */
const EXPRESSION_DECLARATION = new RegExp(
  String.raw`export\s+(?:(?:const|let|var)\s*(?:[{[]|(?<=\s)${NAME}\s*(?:[=:;,]|(?=\n|$)))|type\s+${WHOLE_NAME}[^=\n]*=|default\s*(?:["'${'`'}{[(<\d!-]|(?<=\s)(?:(?:new|await|async|typeof)\s+)?${NAME}(?:\.${NAME})*\s*(?:[(;?]|=>|(?=\r?(?:\n\s*(?:\n|$)|$|\n(?:import|export)\b)))))`,
  'uy'
)

/** A string up to its closing quote, if it has one */
const STRING = /(?:"(?:[^"\\\n]|\\[\s\S])*|'(?:[^'\\\n]|\\[\s\S])*)((?:"|')?)/y
/** Text that cannot end an expression */
const UNFINISHED = /(?:=>|[=,+*/%&|^?:<([{!~.-])$/
/** A line that carries on the expression before it */
const CONTINUES = /\s*(?:\.(?!\.)|\?|:|&&|\|\||=)/y

function matchAt(pattern: RegExp, text: string, position: number): number | undefined {
  pattern.lastIndex = position
  return pattern.test(text) ? pattern.lastIndex : undefined
}

function blankLineAfter(text: string, position: number): number {
  const blankLine = /\n[ \t\r]*(?=\n)/g
  blankLine.lastIndex = position
  return blankLine.test(text) ? blankLine.lastIndex : text.length
}

function lineEnd(text: string, position: number): number {
  const end = text.indexOf('\n', position)
  return end === -1 ? text.length : end
}

/**
 * Find the end of a declaration
 *
 * @returns The end, or undefined if a bracket or template literal never closes
 */
function declarationEnd(
  text: string,
  start: number,
  endsWithBlock: boolean,
  strings: Strings,
  regularExpressions: RegularExpressions
): number | undefined {
  // Open brackets. '`' stands for a template literal and '$' for a substitution inside one.
  const open: string[] = []
  // The last character that is not a space or in a comment, to tell what may follow
  let last = ''
  let codeEnd = start
  let position = start

  while (position < text.length) {
    const char = text[position]!

    if (open.at(-1) === '`') {
      if (char === '`') open.pop()
      else if (char === '$' && text[position + 1] === '{') {
        open.push('$')
        position++
      }
      position += char === '\\' ? 2 : 1
      last = char
      codeEnd = position
      continue
    }

    if (char === '\n' && open.length === 0 && !endsWithBlock) {
      const code = text.slice(Math.max(start, codeEnd - 2), codeEnd)
      if (!UNFINISHED.test(code)) {
        if (matchAt(CONTINUES, text, position) === undefined) return position
        // The other line breaks before what carries on say the same
        position = matchAt(/\s*/y, text, position)!
        continue
      }
    }
    if (/\s/.test(char)) {
      position++
      continue
    }
    if (char === '/' && text[position + 1] === '/' && last !== ':') {
      position = lineEnd(text, position)
      continue
    }
    if (char === '/' && text[position + 1] === '*') {
      const end = text.indexOf('*/', position + 2)
      if (end === -1) return undefined
      position = end + 2
      continue
    }

    let next = position + 1
    if (char === '"' || char === "'") {
      // An apostrophe in JSX text has no partner on its line and counts as text
      next = strings.endAt(position) ?? next
    } else if (char === '/' && !/[\w$)\]}"'`<]/.test(last)) {
      next = regularExpressions.endAt(position) ?? next
    } else if (char === '<' && open.length === 0 && /[=>]/.test(last) && !endsWithBlock) {
      // Bare JSX. As in MDX, the statement goes on until a blank line.
      return blankLineAfter(text, position)
    } else if (char === '(' || char === '[' || char === '{' || char === '`') {
      open.push(char)
    } else if (char === ')' || char === ']' || char === '}') {
      open.pop()
      if (char === '}' && open.length === 0 && endsWithBlock) return lineEndIfEmpty(text, next)
    } else if (char === ';' && open.length === 0) {
      return lineEndIfEmpty(text, next)
    }
    last = char
    position = codeEnd = next
  }
  return open.length === 0 ? text.length : undefined
}

/** Include the rest of the line when it holds only a semicolon or a comment */
function lineEndIfEmpty(text: string, position: number): number {
  return matchAt(new RegExp(END, 'y'), text, position) ?? position
}

/**
 * Remove import and export statements from MDX
 *
 * As in MDX, a statement starts at the first column and does not interrupt a paragraph. Prose and
 * code samples with lines that begin with `import` or `export` are kept.
 *
 * @param mdx - MDX content string
 * @returns The MDX without its statements
 */
export function removeStatements(mdx: string): string {
  const text = blankNonCode(mdx)
  const keyword = /^(?:import|export)\b/gm
  let result = ''
  let position = 0
  let scanToEnd = true
  const strings = new Strings(mdx, STRING)
  const regularExpressions = new RegularExpressions(mdx)

  for (let match = keyword.exec(text); match; match = keyword.exec(text)) {
    const start = match.index
    if (inParagraph(text, start, position)) continue

    let end: number | undefined
    for (const pattern of WHOLE_STATEMENTS) end ??= matchAt(pattern, text, start)

    if (end === undefined) {
      const block = matchAt(BLOCK_DECLARATION, text, start) !== undefined
      if (!block && matchAt(EXPRESSION_DECLARATION, text, start) === undefined) continue
      // Read the original from here on, because a template literal can hold a fence
      if (scanToEnd) end = declarationEnd(mdx, start, block, strings, regularExpressions)
      if (end === undefined) {
        // One unfinished statement means the text is broken. Scanning to the end again for each
        // later statement would make hostile input slow.
        scanToEnd = false
        end = blankLineAfter(text, start)
      }
    }

    result += mdx.slice(position, start)
    position = keyword.lastIndex = Math.min(end + 1, mdx.length)
  }
  return result + mdx.slice(position)
}

/** Whether the line before is paragraph text, which a statement cannot interrupt */
function inParagraph(text: string, start: number, afterStatement: number): boolean {
  if (start === 0 || start === afterStatement) return false
  const previous = text.slice(text.lastIndexOf('\n', start - 2) + 1, start - 1).trim()
  return previous !== '' && !/^(?:#{1,6}\s|<|-{3,}$)|[>}]$/.test(previous)
}
