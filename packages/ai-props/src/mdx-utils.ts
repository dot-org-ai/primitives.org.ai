/**
 * MDX utility functions
 *
 * Internal utilities for MDX parsing, component extraction, and cache keys.
 *
 * @packageDocumentation
 */

import { stableText } from 'ai-functions/stable-text'
import { DEFAULT_MODEL } from './cache.js'
import { HeldPage, maskCode } from './mdx-code.js'
import { MAX_YAML_DEPTH, plainValue, readFlow, readQuoted } from './yaml-flow.js'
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

/** A value of the frontmatter as it is in the page: an object as JSON, and a list with commas */
function pageText(value: unknown): string {
  if (Array.isArray(value)) return value.map((item) => (item === null ? '' : pageText(item))).join()
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

/**
 * Puts the values of the frontmatter in the places with their names, such as `{title}`, but not in code
 *
 * @returns The page with marks for its code. Call `restore()` when the rest is rendered.
 */
export function fillFrontmatter(body: string, frontmatter: Record<string, unknown>): HeldPage {
  const fill = (text: string, asText = (value: string) => value) => {
    let filled = text
    for (const [name, value] of Object.entries(frontmatter)) {
      // By a function, because `$&` in a value is no reference to the place
      filled = filled.replaceAll(`{${asText(name)}}`, () => asText(pageText(value)))
    }
    return filled
  }
  return new HeldPage(body, fill, (name) => Object.hasOwn(frontmatter, name))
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

/** The same marks behind a key, or in a list item, that is not read */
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

const isItem = (text: string) => /^-(?:\s|$)/.test(text)

/** Splits `key: value`. The key can be in quotes, and any text that YAML allows without them. */
function splitKey(text: string): { key: string; value: string } | undefined {
  const quoted = readQuoted(text)
  const colon = quoted && /^\s*:(?=\s|$)/.exec(text.slice(quoted.end))
  if (colon) return { key: quoted.value, value: text.slice(quoted.end + colon[0].length).trim() }
  if (!/^(?:[^\s\-?:,[\]{}#&*!|>'"%@`]|[-?:]\S)/.test(text)) return undefined
  const end = text.search(/:(?:\s|$)/)
  const key = text.slice(0, end).trimEnd()
  // A comment starts before the colon
  return end < 0 || /\s#/.test(key) ? undefined : { key, value: text.slice(end + 1).trim() }
}

/** As splitKey(), and also `key:value`, which YAML reads as a text */
function splitLooseKey(text: string): { key: string; value: string } | undefined {
  const key = /^[\w$]+(?=:)/.exec(text)?.[0]
  return splitKey(text) ?? (key ? { key, value: text.slice(key.length + 1).trim() } : undefined)
}

/** Reads the lines of the frontmatter from top to bottom. Each method starts at `this.at`. */
class YAMLReader {
  private readonly lines: string[]
  /** All the lines, and where each of them starts there */
  private readonly text: string
  private readonly starts: number[]
  /** The next line that is not blank and no comment */
  private at = 0
  private depth = 0

  constructor(private readonly yaml: string) {
    // The blank lines at the end can belong to a block text
    this.text = yaml.trimStart()
    this.lines = this.text.split('\n')
    let start = 0
    this.starts = this.lines.map(({ length }) => (start += length + 1) - length - 1)
    this.goTo(0)
  }

  /** The keys in the lines with an indent of `min` or more */
  object(min: number): Record<string, unknown> {
    const result: Record<string, unknown> = {}
    this.enter()
    for (; this.at < this.lines.length; ) {
      const { indent, text } = this.line()
      if (indent < min) break
      const pair = isItem(text) ? undefined : splitLooseKey(text)
      if (!pair) {
        this.skip(indent, text)
        continue
      }
      assertSafeKey(pair.key, 'frontmatter')
      result[pair.key] = this.isEmpty(pair.value, indent, 'key')
        ? this.below(indent)
        : this.value(pair.value, indent)
      if (/^[&!]/.test(pair.value)) this.skipList(indent)
    }
    this.depth--
    return result
  }

  /** The items in the lines with an indent of `min` or more, up to the next key */
  private list(min: number): unknown[] {
    const result: unknown[] = []
    let last = min
    this.enter()
    for (; this.at < this.lines.length; ) {
      const { indent, text } = this.line()
      if (indent < min) break
      if (text.startsWith('-')) {
        last = indent
        result.push(this.item(indent, text))
      } else if (splitKey(text) || (indent <= last && splitLooseKey(text))) {
        break
      } else {
        this.skip(indent, text)
      }
    }
    this.depth--
    return result
  }

  private item(indent: number, text: string): unknown {
    const value = text.slice(1).trim()
    // `-x` is a text in YAML, and `-[` is no list without an end
    if (/^-[[{]/.test(text)) {
      this.goTo(this.at + 1)
      return value
    }
    if (!isItem(text)) return this.value(value, indent)
    if (this.isEmpty(value, indent, 'item')) {
      this.goTo(this.at + 1)
      const next = this.at < this.lines.length ? this.line() : undefined
      if (!next || next.indent <= indent) return ''
      if (isItem(next.text)) return this.list(indent + 1)
      const inBrackets = this.brackets(next.text, indent)
      if (inBrackets) return inBrackets.value
      return splitKey(next.text) ? this.object(indent + 1) : ''
    }
    const isList = isItem(value)
    if (!isList && !splitKey(value)) return this.value(value, indent)
    // Its first line is that of the item without the `-`
    const line = this.lines[this.at]!
    const column = line.indexOf(value, indent + 1)
    this.lines[this.at] = ' '.repeat(column) + line.slice(column)
    return isList ? this.list(indent + 1) : this.object(indent + 1)
  }

  /**
   * Whether there is no value, but perhaps a comment. In YAML `#fff` is one too. Here it is a text,
   * unless the value is below.
   */
  private isEmpty(value: string, indent: number, of: 'key' | 'item'): boolean {
    if (!value.startsWith('#')) return value === ''
    if (/^#(?:\s|$)/.test(value)) return true
    let next = this.at + 1
    while (isSkipped(this.lines[next])) next++
    const line = this.lines[next]
    if (line === undefined) return false
    // A list can have the indent of its key
    const isBelow = of === 'key' && indentOf(line) === indent && isItem(line.trim())
    return isBelow || indentOf(line) > indent
  }

  /** What is below a key without a value */
  private below(indent: number): unknown {
    this.goTo(this.at + 1)
    const next = this.at < this.lines.length ? this.line() : undefined
    if (next && next.indent >= indent && next.text.startsWith('-')) return this.list(indent)
    const inBrackets = next && next.indent > indent && this.brackets(next.text, indent)
    if (inBrackets) return inBrackets.value
    return this.object(indent + 1)
  }

  /** The list or object in brackets that is this line. It can go on in the lines below. */
  private brackets(text: string, indent: number): { value: unknown } | undefined {
    return /^[[{]/.test(text) ? this.flow(text, indent) : undefined
  }

  /** As brackets(), for the value at the end of this line, and also for a text in quotes */
  private flow(value: string, indent: number): { value: unknown } | undefined {
    if (!/^[[{"']/.test(value)) return undefined
    const start = this.starts[this.at]! + this.lines[this.at]!.lastIndexOf(value)
    const flow = readFlow(this.text, start, indent)
    if (!flow) return undefined
    while (this.starts[this.at]! <= flow.end) this.at++
    this.goTo(this.at)
    return flow
  }

  /** The value of a key or an item in this line */
  private value(value: string, indent: number): unknown {
    const marks = BLOCK.exec(value)
    if (marks) {
      const block = readBlock(this.lines, this.at + 1, indent, marks)
      this.goTo(block.next)
      if (this.isDeeper(indent)) this.fail('its indent is less than that of the text before')
      return block.text
    }
    const flow = this.flow(value, indent)
    if (flow) return flow.value
    const start = this.at
    this.goTo(start + 1)
    if (/^[|>]/.test(value) && this.isDeeper(indent)) {
      this.at = start
      this.fail('expected only | or > with - or + and an indent before a block text')
    }
    // What has an anchor or a tag is not read, nor are the lines below that belong to it
    while (/^[&!]/.test(value) && this.isDeeper(indent)) this.goTo(this.at + 1)
    return parseYAMLValue(value)
  }

  /** Goes past a line that is not read. The text below `? |` holds no keys. */
  private skip(indent: number, text: string): void {
    const marks = OTHER_BLOCK.exec(text)?.[1]
    if (marks) this.value(marks, indent)
    else this.goTo(this.at + 1)
  }

  private line(): { indent: number; text: string } {
    const line = this.lines[this.at]!
    return { indent: indentOf(line), text: line.trim() }
  }

  /** Skips a list at the indent of its key. The key has an anchor or a tag, and so is not read. */
  private skipList(indent: number): void {
    while (
      this.isDeeper(indent) ||
      (this.at < this.lines.length && this.line().indent === indent && isItem(this.line().text))
    ) {
      this.goTo(this.at + 1)
    }
  }

  private isDeeper(indent: number): boolean {
    return this.at < this.lines.length && indentOf(this.lines[this.at]!) > indent
  }

  private goTo(index: number): void {
    while (isSkipped(this.lines[index])) index++
    this.at = index
  }

  private enter(): void {
    if (++this.depth > MAX_YAML_DEPTH) this.fail('too many objects and lists in one another')
  }

  private fail(problem: string): never {
    const position = this.yaml.length - this.text.length + this.starts[this.at]!
    const lines = this.yaml.slice(0, position).split('\n')
    const text = this.yaml.slice(position).split('\n', 1)[0]!.trim().slice(0, 80)
    throw createParseError(
      `Invalid YAML in line ${lines.length} of the frontmatter: ${problem}: ${text}`,
      this.yaml,
      position
    )
  }
}

/**
 * Parse YAML frontmatter
 *
 * Handles texts, block texts (`|` and `>`), numbers, booleans, comments, and lists and objects in one
 * another, also in brackets. The README says what it does not read.
 *
 * @param yaml - YAML content string
 * @returns Parsed key-value pairs
 * @throws Error if YAML is invalid
 */
export function parseYAML(yaml: string): Record<string, unknown> {
  return new YAMLReader(yaml).object(0)
}

/**
 * Parse a YAML value to its appropriate type
 *
 * @param value - YAML value string
 * @returns Parsed value
 * @throws Error if value is malformed
 */
export function parseYAMLValue(value: string): unknown {
  if (/^["']/.test(value)) {
    const quoted = readQuoted(value)
    if (quoted && /^(?:$|\s+(?:$|#))/.test(value.slice(quoted.end))) return quoted.value
    // Broken YAML, such as `'it's'`
    return value.length > 1 && value.endsWith(value[0]!) ? value.slice(1, -1) : value
  }

  // In brackets, a `#` can be in a text in quotes
  if (/^(?:\[[^]*\]|\{[^]*\})$/.test(value)) return value

  // The comment behind a value starts after a blank
  const comment = value.search(/\s#/)
  const text = comment < 0 ? value : value.slice(0, comment).trimEnd()

  // Check for invalid YAML (incomplete objects/arrays)
  if (text.startsWith('[') && !text.endsWith(']')) {
    throw createParseError('Invalid YAML: unclosed array')
  }
  if (text.startsWith('{') && !text.endsWith('}')) {
    throw createParseError('Invalid YAML: unclosed object')
  }

  return plainValue(text)
}

/**
 * Extract component names from MDX content
 *
 * Finds all PascalCase JSX component tags.
 *
 * @param content - MDX body content
 * @param masked - The content without its code, if it is known
 * @returns Array of unique component names
 */
export function extractComponents(content: string, masked = maskCode(content)): string[] {
  const components = new Set<string>()

  // Match JSX component tags (PascalCase)
  // Self-closing: <Component />
  // Opening: <Component>
  const tagRegex = new RegExp(`<(${COMPONENT_NAME})(?:\\s|>|/)`, 'gu')
  let match

  while ((match = tagRegex.exec(masked)) !== null) {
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
 * @param masked - The tag without the text of its strings, which is no name of a prop
 * @returns Props object
 */
export function extractPropsFromTag(tag: string, masked = tag): Record<string, unknown> {
  const props: Record<string, unknown> = {}

  // Extract string props: name="value"
  const stringPropRegex = /(?<!\w)(\w+)="([^"]*)"/g
  let match

  while ((match = stringPropRegex.exec(masked)) !== null) {
    const name = match[1]
    if (name !== undefined && match[2] !== undefined) {
      assertSafeKey(name, 'component props')
      const end = stringPropRegex.lastIndex - 1
      props[name] = tag.slice(end - match[2].length, end)
    }
  }

  // Extract expression props: name={expression}
  const exprPropRegex = /(?<!\w)(\w+)=\{([^}]*)(\})?/g
  while ((match = exprPropRegex.exec(masked)) !== null) {
    if (!match[3]) break // The text ends first
    const name = match[1]
    if (name !== undefined && match[2] !== undefined) {
      assertSafeKey(name, 'component props')
      const end = exprPropRegex.lastIndex - 1
      const exprValue = tag.slice(end - match[2].length, end)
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
  while ((match = booleanPropRegex.exec(masked)) !== null) {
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
 * @param masked - The content without its code, if it is known
 * @returns Map of component names to their props
 */
export function extractComponentProps(
  content: string,
  masked = maskCode(content)
): Record<string, Record<string, unknown>> {
  const componentProps: Record<string, Record<string, unknown>> = {}

  // Match full component tags (including multi-line)
  const tagRegex = new RegExp(`<(${COMPONENT_NAME})([^]*?)/?>`, 'gu')
  let match

  // After the last `>` no tag ends, so nothing needs to look for the end of one
  const tags = masked.slice(0, masked.lastIndexOf('>') + 1)
  while ((match = tagRegex.exec(tags)) !== null) {
    const componentName = match[1]
    const propsStr = match[2]
    if (componentName === undefined || propsStr === undefined) continue

    const start = match.index + 1 + componentName.length
    const props = extractPropsFromTag(content.slice(start, start + propsStr.length), propsStr)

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
 * @param masked - The content without its code, if it is known
 * @throws MDXParseError if syntax is invalid
 */
export function validateMDX(content: string, masked = maskCode(content)): void {
  // Check for incomplete tags at the end of content
  const tagStarts: Array<{ name: string; index: number }> = []
  const tagStartRegex = new RegExp(`<(${COMPONENT_NAME})`, 'gu')
  let match

  while ((match = tagStartRegex.exec(masked)) !== null) {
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
    const tagContent = masked.slice(start.index, endBound)

    if (!tagContent.includes('>')) {
      throw createParseError(
        `Invalid MDX syntax: incomplete tag <${start.name}`,
        content,
        start.index
      )
    }
  }

  // Check for invalid prop syntax: prop=>
  const invalidPropMatch = masked.match(/(?<!\w)\w+=\s*>/)
  if (invalidPropMatch) {
    const { index } = invalidPropMatch
    throw createParseError('Invalid MDX syntax: incomplete prop value', content, index)
  }

  // Validate matching open/close tags
  const allTagsRegex = new RegExp(`</?(${COMPONENT_NAME})[^]*?>`, 'gu')
  const tagMatches: Array<{ name: string; type: 'open' | 'close' | 'selfClose'; full: string }> = []

  const complete = masked.slice(0, masked.lastIndexOf('>') + 1)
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
      if (typeof v === 'string' && !v.includes('"')) {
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
