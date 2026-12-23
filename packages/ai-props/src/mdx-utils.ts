/**
 * MDX utility functions
 *
 * Internal utilities for MDX parsing, component extraction, and cache keys.
 *
 * @packageDocumentation
 */

import { stableText } from 'ai-functions/stable-text'
import { DEFAULT_MODEL } from './cache.js'
import type { MDXParseError } from './mdx-types.js'

/**
 * Default cache TTL for MDX parsing (5 minutes)
 */
export const MDX_CACHE_TTL = 5 * 60 * 1000

/**
 * Create an MDX parse error with location information
 *
 * @param message - Error message
 * @param source - Source content where error occurred
 * @param position - Position in source (optional)
 * @returns MDXParseError
 */
export function createParseError(
  message: string,
  source?: string,
  position?: number
): MDXParseError {
  const error = new Error(message) as MDXParseError
  if (source !== undefined) {
    error.source = source
  }

  if (source && position !== undefined) {
    const lines = source.slice(0, position).split('\n')
    error.line = lines.length
    error.column = (lines[lines.length - 1]?.length || 0) + 1
  }

  return error
}

/** What can follow the first letter in the name of a component, such as `Card.Title` or `Card-2` */
const COMPONENT_NAME_PART = String.raw`[\p{ID_Continue}$.:\-]`

/** The whole name of a component, for a pattern with the flag `u` */
export const COMPONENT_NAME = `[A-Z]${COMPONENT_NAME_PART}*(?!${COMPONENT_NAME_PART})`

/** Puts the values of the frontmatter in the places with their names, such as `{title}` */
export function fillFrontmatter(text: string, frontmatter: Record<string, unknown>): string {
  let filled = text
  for (const [name, value] of Object.entries(frontmatter)) {
    // By a function, because `$&` in a value is no reference to the place
    filled = filled.replaceAll(`{${name}}`, () => String(value))
  }
  return filled
}

/**
 * Reject a key that would set the prototype of the object it is assigned to
 *
 * Call this before `object[key] = value` when the key comes from parsed text. Every other key,
 * `constructor` and `prototype` included, becomes an ordinary own property.
 *
 * @param key - Key read from the text
 * @param where - What the key belongs to, for the error message
 */
export function assertSafeKey(key: string, where: string): void {
  if (key === '__proto__') {
    throw createParseError(`Invalid ${where}: the key \`__proto__\` is not allowed`)
  }
}

/** A line that YAML skips, except in a block text */
const isSkipped = (line: string | undefined) => line !== undefined && /^\s*(?:#|$)/.test(line)

const indentOf = (line: string) => line.length - line.trimStart().length

/** The marks of a block text: `|` or `>`, then `-` or `+` and the indent, in any order */
const BLOCK = /^([|>])(?:([+-])([1-9])?|([1-9])([+-])?)?(?:\s+#[^]*)?$/

/** The same marks behind a key, or in a list item, that is not read here */
const OTHER_BLOCK = /(?::|^-)\s+([|>][-+1-9]{0,2})(?:\s+#[^]*)?$/

/**
 * Reads the block text whose marks are in the line before `start`. Blank lines and those with a `#`
 * belong to it. `parent` is the indent of the line with the marks.
 *
 * @returns The text, and the index of the first line after it
 */
function readBlock(
  lines: string[],
  start: number,
  parent: number,
  [, style, chompFirst, indentLast, indentFirst, chompLast]: RegExpMatchArray
): { text: string; next: number } {
  const spaces = (line: string) => /^ */.exec(line)![0].length
  const given = Number(indentLast ?? indentFirst ?? 0)
  let indent = given && parent + given
  const texts: string[] = []
  let next = start
  for (; next < lines.length; next++) {
    const line = lines[next]!.replace(/\r$/, '')
    const isBlank = line.trim() === ''
    if (!isBlank) {
      indent ||= Math.max(spaces(line), parent + 1)
      if (spaces(line) < indent) break
    }
    texts.push(indent && spaces(line) >= indent ? line.slice(indent) : '')
  }

  // Blanks behind the indent are text, unless there is no other
  let end = texts.some((line) => line.trim()) ? texts.length : 0
  while (end > 0 && texts[end - 1] === '') end--
  const chomp = chompFirst ?? chompLast
  // The line break of the last line, and with + those of the blank lines after it
  const breaks = chomp === '-' ? 0 : Math.min(end, 1) + (chomp === '+' ? texts.length - end : 0)
  const body = texts.slice(0, end)
  return { text: (style === '|' ? body.join('\n') : folded(body)) + '\n'.repeat(breaks), next }
}

/** Joins lines with a blank, but keeps the line breaks at blank lines and at those with an indent */
function folded(lines: string[]): string {
  let text = ''
  let blankLines = 0
  let before: string | undefined
  for (const line of lines) {
    if (line === '') {
      blankLines++
      continue
    }
    const isKept = before !== undefined && (/^[ \t]/.test(before) || /^[ \t]/.test(line))
    const breaks = '\n'.repeat(blankLines + (isKept ? 1 : 0))
    text += (breaks || (before === undefined ? '' : ' ')) + line
    before = line
    blankLines = 0
  }
  return text
}

/**
 * Parse YAML frontmatter
 *
 * Handles basic YAML types: strings, block texts (`|` and `>`), numbers, booleans, arrays, and
 * nested objects.
 *
 * @param yaml - YAML content string
 * @returns Parsed key-value pairs
 * @throws Error if YAML is invalid
 */
export function parseYAML(yaml: string): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  // The blank lines at the end can belong to a block text
  const text = yaml.trimStart()
  const lines = text.split('\n')

  const fail = (index: number, problem: string): never => {
    const before = yaml.length - text.length
    const position = lines.slice(0, index).reduce((sum, line) => sum + line.length + 1, before)
    const line = yaml.slice(0, position).split('\n').length
    throw createParseError(
      `Invalid YAML in line ${line} of the frontmatter: ${problem}: ${lines[index]!.trim()}`,
      yaml,
      position
    )
  }
  /** The next line from `index` that is not blank and no comment */
  const significant = (index: number) => {
    while (isSkipped(lines[index])) index++
    return index
  }
  const isDeeper = (index: number, indent: number) =>
    index < lines.length && indentOf(lines[index]!) > indent

  /** The value of a key or a list item in line `index` */
  const readValue = (value: string, index: number, indent: number): unknown => {
    const marks = BLOCK.exec(value)
    if (marks) {
      const block = readBlock(lines, index + 1, indent, marks)
      nextIndex = significant(block.next)
      if (isDeeper(nextIndex, indent))
        fail(nextIndex, 'its indent is less than that of the text before')
      return block.text
    }
    if (/^[|>]/.test(value) && isDeeper(significant(index + 1), indent)) {
      fail(index, 'expected only | or > with - or + and an indent before a block text')
    }
    return parseYAMLValue(value)
  }

  // Stack for tracking nested objects
  // Each entry stores: the parent object, the parent indent level, and the current object's indent
  const stack: Array<{
    parentObj: Record<string, unknown>
    parentIndent: number
    thisIndent: number
  }> = []
  let currentObj: Record<string, unknown> = result
  let currentIndent = -1 // Use -1 for root level
  let currentArray: unknown[] | null = null

  let nextIndex = 0
  for (let index = significant(0); index < lines.length; index = significant(nextIndex)) {
    const line = lines[index]!
    nextIndex = index + 1

    // Calculate indentation
    const indent = indentOf(line)

    // Pop stack if we've dedented (back to a parent level or sibling)
    while (stack.length > 0 && indent <= stack[stack.length - 1]!.thisIndent) {
      const popped = stack.pop()!
      currentObj = popped.parentObj
      currentIndent = popped.parentIndent
      currentArray = null
    }

    // Check for array item
    const arrayMatch = line.match(/^(\s*)-\s*(?!\s)(.*)$/)
    if (arrayMatch && arrayMatch[2] !== undefined && currentArray !== null) {
      const value = arrayMatch[2].trim()
      // A list item with a key, such as `- note: |`, stays a text. The lines of its block hold no keys.
      const inner = BLOCK.exec(OTHER_BLOCK.exec(value)?.[1] ?? '')
      if (inner) {
        const column = line.indexOf(value, indent + 1)
        nextIndex = readBlock(lines, index + 1, column, inner).next
      }
      currentArray.push(inner ? parseYAMLValue(value) : readValue(value, index, indent))
      continue
    }

    // Check for key-value pair (supporting special chars like $)
    const keyMatch = line.match(/^(\s*)([\w$]+):\s*(?!\s)(.*)$/)
    if (keyMatch && keyMatch[2] !== undefined && keyMatch[3] !== undefined) {
      const key = keyMatch[2]
      assertSafeKey(key, 'frontmatter')
      const value = keyMatch[3].trim()

      // If the value is empty, this might be a nested object or array
      if (value === '') {
        // Check if this is an array or nested object by looking at the next line
        const nextLine = lines[significant(index + 1)]

        if (nextLine && nextLine.trim().startsWith('-')) {
          // It's an array
          currentArray = []
          currentObj[key] = currentArray
        } else {
          // It's a nested object
          const nestedObj: Record<string, unknown> = {}
          currentObj[key] = nestedObj
          stack.push({
            parentObj: currentObj,
            parentIndent: currentIndent,
            thisIndent: indent,
          })
          currentObj = nestedObj
          currentIndent = indent
          currentArray = null
        }
      } else {
        currentObj[key] = readValue(value, index, indent)
        currentArray = null
      }
      continue
    }

    // The text of a key that is not read, such as `my-key: |`, holds no keys
    const marks = OTHER_BLOCK.exec(line.trim())?.[1]
    if (marks) readValue(marks, index, indent)
  }

  return result
}

/**
 * Parse a YAML value to its appropriate type
 *
 * @param value - YAML value string
 * @returns Parsed value
 * @throws Error if value is malformed
 */
export function parseYAMLValue(value: string): unknown {
  // Boolean
  if (value === 'true') return true
  if (value === 'false') return false

  // Number
  const num = Number(value)
  if (!isNaN(num) && value !== '') return num

  // String (remove quotes if present)
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1)
  }

  // Check for invalid YAML (incomplete objects/arrays)
  if (value.startsWith('[') && !value.endsWith(']')) {
    throw createParseError('Invalid YAML: unclosed array')
  }
  if (value.startsWith('{') && !value.endsWith('}')) {
    throw createParseError('Invalid YAML: unclosed object')
  }

  return value
}

/**
 * Extract component names from MDX content
 *
 * Finds all PascalCase JSX component tags.
 *
 * @param content - MDX body content
 * @returns Array of unique component names
 */
export function extractComponents(content: string): string[] {
  const components = new Set<string>()

  // Match JSX component tags (PascalCase)
  // Self-closing: <Component />
  // Opening: <Component>
  const tagRegex = new RegExp(`<(${COMPONENT_NAME})(?:\\s|>|/)`, 'gu')
  let match

  while ((match = tagRegex.exec(content)) !== null) {
    if (match[1]) {
      components.add(match[1])
    }
  }

  return Array.from(components)
}

/**
 * Extract props from a component tag string
 *
 * Parses string props, expression props, and boolean props.
 *
 * @param tag - Component tag content (attributes portion)
 * @returns Props object
 */
export function extractPropsFromTag(tag: string): Record<string, unknown> {
  const props: Record<string, unknown> = {}

  // Extract string props: name="value"
  const stringPropRegex = /(?<!\w)(\w+)="([^"]*)"/g
  let match

  while ((match = stringPropRegex.exec(tag)) !== null) {
    const name = match[1]
    const value = match[2]
    if (name !== undefined && value !== undefined) {
      assertSafeKey(name, 'component props')
      props[name] = value
    }
  }

  // Extract expression props: name={expression}
  const exprPropRegex = /(?<!\w)(\w+)=\{([^}]*)(\})?/g
  while ((match = exprPropRegex.exec(tag)) !== null) {
    if (!match[3]) break // The text ends first
    const name = match[1]
    const exprValue = match[2]
    if (name !== undefined && exprValue !== undefined) {
      assertSafeKey(name, 'component props')
      try {
        // Try to parse as JSON
        props[name] = JSON.parse(exprValue)
      } catch {
        // Try to evaluate simple expressions
        if (exprValue === 'true') {
          props[name] = true
        } else if (exprValue === 'false') {
          props[name] = false
        } else if (!isNaN(Number(exprValue))) {
          props[name] = Number(exprValue)
        } else {
          // Keep as expression string
          props[name] = exprValue
        }
      }
    }
  }

  // Extract boolean props (word not followed by =)
  const booleanPropRegex = /\s([a-z][a-zA-Z0-9]*)(?=\s|>|\/|$)/g
  while ((match = booleanPropRegex.exec(tag)) !== null) {
    const name = match[1]
    // Only add if not already defined
    if (name !== undefined && !Object.hasOwn(props, name)) {
      props[name] = true
    }
  }

  return props
}

/**
 * Extract component props from all components in MDX content
 *
 * @param content - MDX body content
 * @returns Map of component names to their props
 */
export function extractComponentProps(content: string): Record<string, Record<string, unknown>> {
  const componentProps: Record<string, Record<string, unknown>> = {}

  // Match full component tags (including multi-line)
  const tagRegex = new RegExp(`<(${COMPONENT_NAME})([^]*?)/?>`, 'gu')
  let match

  // After the last `>` no tag ends, so nothing needs to look for the end of one
  const tags = content.slice(0, content.lastIndexOf('>') + 1)
  while ((match = tagRegex.exec(tags)) !== null) {
    const componentName = match[1]
    const propsStr = match[2]
    if (componentName === undefined || propsStr === undefined) continue

    const props = extractPropsFromTag(propsStr)

    if (Object.keys(props).length > 0) {
      // Merge with existing props for this component
      Object.assign((componentProps[componentName] ??= {}), props)
    }
  }

  return componentProps
}

/**
 * Validate MDX syntax
 *
 * Checks for unclosed tags and invalid prop syntax.
 *
 * @param content - MDX body content
 * @throws MDXParseError if syntax is invalid
 */
export function validateMDX(content: string): void {
  // Check for incomplete tags at the end of content
  const tagStarts: Array<{ name: string; index: number }> = []
  const tagStartRegex = new RegExp(`<(${COMPONENT_NAME})`, 'gu')
  let match

  while ((match = tagStartRegex.exec(content)) !== null) {
    const name = match[1]
    if (name !== undefined) {
      tagStarts.push({ name, index: match.index })
    }
  }

  // For each tag start, check if there's a closing >
  for (let i = 0; i < tagStarts.length; i++) {
    const start = tagStarts[i]
    if (!start) continue
    const endBound = tagStarts[i + 1]?.index ?? content.length
    const tagContent = content.slice(start.index, endBound)

    if (!tagContent.includes('>')) {
      throw createParseError(
        `Invalid MDX syntax: incomplete tag <${start.name}`,
        content,
        start.index
      )
    }
  }

  // Check for invalid prop syntax: prop=>
  const invalidPropMatch = content.match(/(?<!\w)\w+=\s*>/)
  if (invalidPropMatch) {
    const position = content.indexOf(invalidPropMatch[0])
    throw createParseError('Invalid MDX syntax: incomplete prop value', content, position)
  }

  // Validate matching open/close tags
  const allTagsRegex = new RegExp(`</?(${COMPONENT_NAME})[^]*?>`, 'gu')
  const tagMatches: Array<{ name: string; type: 'open' | 'close' | 'selfClose'; full: string }> = []

  const complete = content.slice(0, content.lastIndexOf('>') + 1)
  while ((match = allTagsRegex.exec(complete)) !== null) {
    const full = match[0]
    const name = match[1]
    if (name === undefined) continue

    if (full.startsWith('</')) {
      tagMatches.push({ name, type: 'close', full })
    } else if (full.trimEnd().endsWith('/>')) {
      tagMatches.push({ name, type: 'selfClose', full })
    } else {
      tagMatches.push({ name, type: 'open', full })
    }
  }

  // Count opens and closes per tag name
  const openCount: Record<string, number> = {}
  const closeCount: Record<string, number> = {}

  for (const tag of tagMatches) {
    if (tag.type === 'open') {
      openCount[tag.name] = (openCount[tag.name] || 0) + 1
    } else if (tag.type === 'close') {
      closeCount[tag.name] = (closeCount[tag.name] || 0) + 1
    }
  }

  // Each open tag should have a matching close tag
  for (const name of Object.keys(openCount)) {
    const opens = openCount[name] || 0
    const closes = closeCount[name] || 0
    if (opens > closes) {
      throw createParseError(`Invalid MDX syntax: unclosed <${name}> tag`, content)
    }
  }
}

const escaped = (name: string) => name.replace(/[$.]/g, '\\$&')

/** Starts a tag of this component, and not one of a component whose name starts with this name */
const tagOf = (name: string) => `<${escaped(name)}(?!${COMPONENT_NAME_PART})[^>]*`

/** Replaces each `<Name … />` */
export function replaceSelfClosing(text: string, name: string, replacement: () => string): string {
  // Also takes a tag without an end, so that the text is not read again for each of them
  return text.replace(new RegExp(`${tagOf(name)}>?`, 'gu'), (tag) =>
    tag.endsWith('/>') ? replacement() : tag
  )
}

/** Replaces each `<Name …>` up to its first `</Name>`, which can have blanks before the `>` */
export function replaceElements(
  text: string,
  name: string,
  replacement: (children: string) => string
): string {
  const open = new RegExp(`${tagOf(name)}>`, 'gu')
  const tags = text.slice(0, text.lastIndexOf('>') + 1)
  const close = new RegExp(`</${escaped(name)}\\s*>`, 'gu')
  let result = ''
  let position = 0
  for (let match = open.exec(tags); match; match = open.exec(tags)) {
    close.lastIndex = open.lastIndex
    const end = close.exec(text)
    if (!end) break
    result += text.slice(position, match.index) + replacement(text.slice(open.lastIndex, end.index))
    position = open.lastIndex = close.lastIndex
  }
  return result + text.slice(position)
}

/**
 * Serialize props to JSX attribute string
 *
 * @param props - Props object
 * @returns JSX attribute string
 */
export function serializeProps(props: Record<string, unknown>): string {
  return Object.entries(props)
    .map(([k, v]) => {
      if (typeof v === 'string') {
        return `${k}="${v}"`
      }
      return `${k}={${JSON.stringify(v)}}`
    })
    .join(' ')
}

/**
 * Create a cache key for MDX props generation
 *
 * @param componentName - Component name
 * @param schema - Component schema
 * @param context - Frontmatter context
 * @param model - The model that generates the props
 * @returns Cache key string
 */
export function createMDXCacheKey(
  componentName: string,
  schema: Record<string, string>,
  context?: Record<string, unknown>,
  model: string = DEFAULT_MODEL
): string {
  return `mdx:${stableText([componentName, schema, context, model])}`
}
