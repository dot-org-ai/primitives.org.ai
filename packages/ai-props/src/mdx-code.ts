/**
 * Finds the parts of an MDX page that are code or strings, where a tag or a `{name}` is only text
 *
 * This follows MDX: fences and code spans of Markdown, and strings and comments in braces. What is broken
 * there, such as a brace without an end, is text here, because the page can still be rendered.
 *
 * @packageDocumentation
 */

import { findTexts, type Children, type PropStrings } from './real-tags.js'
import type { TextRange } from './text-finder.js'

export interface CodePart {
  start: number
  end: number
  /**
   * - `code`: a fence, a code span, `\<` or `\{`, or a comment or template literal in braces
   * - `string`: a string in braces, with its quotes
   * - `attribute`: `"…"` in a tag, with its quotes. A `{name}` in it is a place for a value.
   * - `place`: `{name}` as the value of a prop, if `isPlace` says so
   */
  kind: 'code' | 'string' | 'attribute' | 'place'
}

const TAG_NAME = /<\/?(?:[\p{ID_Start}$_][\p{ID_Continue}$.:-]*)?/uy
const PROP_NAME = /[\p{ID_Start}$_][\p{ID_Continue}$.:-]*/uy
const SPACE = /\s*/y
const TAG_END = /(?:\/\s*)?>/y
const EQUALS = /\s*=\s*/y
const STRING = /"(?:[^"\\\n]|\\[^])*"|'(?:[^'\\\n]|\\[^])*'/y
/** What a string or a template literal can follow. Elsewhere a quote can be an apostrophe. */
const BEFORE_VALUE = /(?:[{[(,;:=+?&|!*%~-]|=>|\b(?:return|typeof|case|in|of|await|new))$/
/** The marks of block quotes and list items, and the blanks around them */
const CONTAINERS = /(?:[ \t]*(?:>|(?:[-+*]|\d{1,9}[.)])(?=[ \t\r\n]|$)))*[ \t]*/y
const FENCE = /(`{3,})(?=[^`\n]*(?:\n|$))|~{3,}/y
const HEADING = /#{1,6}(?=[ \t\r\n]|$)/y
/** A line across the page, which can look like the marks of lists */
const BREAK = /[ \t]*(?:(?:\*[ \t]*){3,}|(?:_[ \t]*){3,}|(?:-[ \t]*){3,})\r?(?=\n|$)/y
const BLANK = /[ \t]*\r?(?=\n|$)/y
/** A blank line, or one below a heading */
const PARAGRAPH_END = /(?:=+|-+)?[ \t]*\r?(?=\n|$)/y

/** A number that starts no list directly below a paragraph: any but 1 */
const LATER_NUMBER = /(?<!\d)(?!1[.)])\d+[.)]/

/** What can start code, a tag or braces in a text */
const SPECIAL = /[\\`<{]/g

/** How often the text can be read again for tags and braces without an end */
const MAX_READS = 12

interface Line {
  /** The number of `>`, and the marks behind the last of them */
  quotes: number
  marks: string
  /** Where the text of the line starts */
  content: number
  /** The column where the marks start */
  column: number
  /** Whether a quote of the line is in a list item that starts in it */
  isInItem: boolean
}

/** The column behind `text`, which starts in the column `from`. A tab goes to the next multiple of 4. */
function columnAfter(text: string, from: number): number {
  let column = from
  for (const char of text) column += char === '\t' ? 4 - (column % 4) : 1
  return column
}

class CodeFinder {
  readonly parts: CodePart[] = []
  /** The places of the runs of backticks for each length, and the first of them still ahead */
  private readonly runs = new Map<number, { places: number[]; next: number }>()
  /** The last place that was found for a text, to not look for it again */
  private readonly found = new Map<string, { from: number; at: number }>()
  /** The last place that `nextSpecial` found, to not look for it again */
  private special = { from: 0, at: -1 }
  /** The columns of the lists around the line, and in how many block quotes they are */
  private lists: number[] = []
  private quotes = 0
  private readsLeft: number

  constructor(
    private readonly text: string,
    private readonly from: number,
    private readonly isPlace: (name: string) => boolean
  ) {
    this.readsLeft = MAX_READS * text.length
    for (const { index, 0: run } of text.matchAll(/`+/g)) {
      const same = this.runs.get(run.length)
      if (same) same.places.push(index)
      else this.runs.set(run.length, { places: [index], next: 0 })
    }
  }

  /** Whether the quotes around the line can be in a list item */
  private isQuoteInItem = false

  /** In how many quotes the last paragraph is, or -1 below other lines */
  private textQuotes = -1

  find(): CodePart[] {
    for (let start = this.from; start < this.text.length; ) {
      const line = this.line(start, true)
      const isBlank = this.isBlank(line.content)
      const fence = this.match(FENCE, line.content)
      const isInNewQuote = line.quotes > 0 && line.quotes !== this.quotes
      if (!isBlank || isInNewQuote || /[^ \t]/.test(line.marks)) this.enterLists(line, isBlank)
      if (fence) {
        const end = this.fenceEnd(this.lineEnd(start) + 1, fence, line.quotes)
        this.parts.push({ start: line.content, end, kind: 'code' })
        start = this.text[end] === '\n' ? end + 1 : end
        this.textQuotes = -1
      } else {
        this.textQuotes = -1
        start = isBlank ? this.lineEnd(start) + 1 : this.inline(line)
      }
    }
    return this.parts
  }

  private match(pattern: RegExp, at: number): string | undefined {
    pattern.lastIndex = at
    return pattern.exec(this.text)?.[0]
  }

  /** The place of `part` from `at` on, or the length of the text. Ask in the order of the text. */
  private next(part: string, at: number): number {
    const known = this.found.get(part)
    if (known && known.from <= at && at <= known.at) return known.at
    const index = this.text.indexOf(part, at)
    const found = { from: at, at: index < 0 ? this.text.length : index }
    this.found.set(part, found)
    return found.at
  }

  /** The place of the first character from `at` on that can start code or a tag, or the length of the text */
  private nextSpecial(at: number): number {
    if (at < this.special.from || at > this.special.at) {
      SPECIAL.lastIndex = at
      this.special = { from: at, at: SPECIAL.exec(this.text)?.index ?? this.text.length }
    }
    return this.special.at
  }

  private lineEnd(at: number): number {
    const end = this.text.indexOf('\n', at)
    return end < 0 ? this.text.length : end
  }

  private isBlank(at: number): boolean {
    return /^\r?(?:\n|$)/.test(this.text.slice(at, at + 2))
  }

  private line(start: number, isNext = false): Line {
    let containers = this.match(CONTAINERS, start)!
    const number = isNext && this.isInText(containers) ? containers.search(LATER_NUMBER) : -1
    if (number >= 0) {
      containers = containers.slice(0, number)
    }
    const last = containers.lastIndexOf('>')
    let quotes = 0
    for (const char of containers) if (char === '>') quotes++
    const isBreak = this.match(BREAK, start + last + 1) !== undefined
    const length = isBreak ? last + 1 : containers.length
    const column = columnAfter(containers.slice(0, last + 1), 0)
    const isInItem = /[^ \t>]/.test(containers.slice(0, last + 1))
    const marks = containers.slice(last + 1, length)
    return { quotes, marks, content: start + length, column, isInItem }
  }

  /** Whether a line with these marks is in the quotes and the list item of the paragraph above it */
  private isInText(marks: string): boolean {
    const [quotes] = /^(?:[ \t]*>)*/.exec(marks)!
    const parts = quotes.split('>')
    // A quote in a list item is not told from another quote with as many `>`
    if (this.isQuoteInItem || this.textQuotes < 0 || parts.length <= this.textQuotes) return false
    const start = parts.slice(0, this.textQuotes).join('>').length + (this.textQuotes > 0 ? 1 : 0)
    const column = columnAfter(marks.slice(0, start), 0)
    const [blanks] = /^[ \t]*/.exec(marks.slice(start))!
    return columnAfter(blanks, column) - column >= (this.lists.at(-1) ?? 0)
  }

  /** Leaves the lists that ended before this line, and enters those that start in it */
  private enterLists({ quotes, marks, column, isInItem }: Line, isEmpty: boolean): void {
    if (quotes !== this.quotes) {
      this.isQuoteInItem = quotes > this.quotes && (this.isQuoteInItem || this.lists.length > 0)
      this.lists = []
    }
    this.isQuoteInItem ||= isInItem
    this.quotes = quotes
    const blanks = marks.slice(0, marks.length - marks.trimStart().length)
    let at = columnAfter(blanks, column)
    const indent = at - column
    while (this.lists.length > 0 && this.lists.at(-1)! > indent) this.lists.pop()
    // What is right behind the marks is in the innermost of the lists
    for (const { index, 0: mark } of marks.matchAll(/[^ \t]+[ \t]*/g)) {
      const isLast = index + mark.length === marks.length
      const end = columnAfter(mark, at)
      this.lists.push((isEmpty && isLast ? at + mark.trimEnd().length + 1 : end) - column)
      at = end
    }
  }

  /** The end of the last line of a fence. Without a closing one, it goes to the end of what it is in. */
  private fenceEnd(start: number, fence: string, quotes: number): number {
    const column = this.lists.at(-1) ?? 0
    const close = new RegExp(`${fence[0]}{${fence.length},}[ \\t]*\\r?(?=\\n|$)`, 'y')
    let end = start - 1
    for (let at = start; at <= this.text.length; at = end + 1) {
      let content = at
      for (let count = 0; count < quotes; count++) {
        const quote = this.match(/[ \t]*>/y, content)
        if (!quote) return end
        content += quote.length
      }
      const blanks = this.match(/[ \t]*/y, content)!
      const from = quotes > 0 ? columnAfter(this.text.slice(at, content), 0) : 0
      content += blanks.length
      if (columnAfter(blanks, from) - from < column && !this.isBlank(content)) return end
      end = this.lineEnd(content)
      if (this.match(close, content) !== undefined) return end
    }
    return this.text.length
  }

  /** Reads the text that starts in this line. Returns the start of the line after it. */
  private inline({ content, quotes }: Line): number {
    // A tag or braces at the start of a line can go on after a blank line
    let at = this.flow(content, true)
    const isMarkup = at > content && this.match(BLANK, at) !== undefined
    const isText =
      !isMarkup &&
      ![HEADING, BREAK, PARAGRAPH_END].some((line) => this.match(line, content) !== undefined)
    if (isText) this.textQuotes = quotes
    let end = isText ? this.paragraphEnd(at) : this.lineEnd(at)
    for (;;) {
      const place = this.nextSpecial(at)
      if (place >= end) return end + 1
      const char = this.text[place]
      if (char === '\\') {
        // A line break stays, because the next line can start a fence or a list
        at = place + (this.text[place + 1] === '\n' ? 1 : 2)
        if (/[<{]/.test(this.text[place + 1] ?? '')) {
          this.parts.push({ start: place, end: at, kind: 'code' })
        }
      } else if (char === '`') {
        const { length } = this.match(/`+/y, place)!
        const close = this.closingRun(length, place + length, end)
        if (close !== undefined) {
          this.parts.push({ start: place, end: close + length, kind: 'code' })
          at = close + length
        } else {
          at = place + length
        }
      } else {
        at = this.markup(place, end) ?? place + 1
      }
      if (at > end) end = this.paragraphEnd(at)
    }
  }

  private closingRun(length: number, from: number, end: number): number | undefined {
    const same = this.runs.get(length)
    if (!same) return undefined
    while (same.places[same.next]! < from) same.next++
    const place = same.places[same.next]
    return place !== undefined && place < end ? place : undefined
  }

  /** Reads tags and braces that follow one another. Returns where other text starts. */
  private flow(start: number, isKept: boolean): number {
    let at = start
    for (;;) {
      const blanks = this.match(/[ \t]*/y, at)!.length
      const next = this.markup(at + blanks, this.text.length, isKept)
      if (next === undefined) return at
      at = next
    }
  }

  /** The end of the last line of the paragraph that `at` is in */
  private paragraphEnd(at: number): number {
    let end = this.lineEnd(at)
    while (end < this.text.length) {
      const { quotes, marks, content, isInItem } = this.line(end + 1)
      const isItem = /[^ \t]/.test(marks)
      // Outside of a list, only an item with a text can interrupt a paragraph, and only from 1 on
      const isText =
        this.isInText(this.text.slice(end + 1, content)) &&
        (/^[ \t]*(?!1[.)])\d/.test(marks) || (/[+*\d]/.test(marks) && this.isBlank(content)))
      if (isItem && isText && quotes === this.textQuotes) {
        end = this.lineEnd(content)
        continue
      }
      if (
        quotes > this.quotes ||
        isInItem ||
        isItem ||
        this.match(PARAGRAPH_END, content) !== undefined ||
        this.match(BREAK, content) !== undefined ||
        this.match(HEADING, content) !== undefined ||
        this.match(FENCE, content) !== undefined ||
        this.isMarkupLine(content)
      ) {
        return end
      }
      end = this.lineEnd(content)
    }
    return end
  }

  private isMarkupLine(content: number): boolean {
    const end = this.flow(content, false)
    return end > content && this.match(BLANK, end) !== undefined
  }

  /** The end of the tag or the braces at `start`, if they have one before `limit` */
  private markup(start: number, limit: number, isKept = true): number | undefined {
    const char = this.text[start]
    if ((char !== '<' && char !== '{') || this.readsLeft < 0) return undefined
    const count = this.parts.length
    const end = char === '<' ? this.tag(start, limit) : this.braces(start, limit)
    if (end === undefined || !isKept) this.parts.length = count
    return end
  }

  private tag(start: number, limit: number): number | undefined {
    let at = start + this.match(TAG_NAME, start)!.length
    const stop = (end?: number) => {
      this.readsLeft -= at - start
      return end
    }
    for (;;) {
      at += this.match(SPACE, at)!.length
      if (at >= limit) return stop()
      const tagEnd = this.match(TAG_END, at)
      if (tagEnd) return stop(at + tagEnd.length)
      if (this.text[at] !== '{') {
        const name = this.match(PROP_NAME, at)
        if (!name) return stop()
        at += name.length
        const equals = this.match(EQUALS, at)
        if (!equals) continue
        at += equals.length
      }
      const quote = this.text[at]
      if (quote === '"' || quote === "'") {
        const end = this.next(quote, at + 1) + 1
        if (end > limit) return stop()
        this.parts.push({ start: at, end, kind: 'attribute' })
        at = end
      } else if (quote === '{') {
        const count = this.parts.length
        const end = this.braces(at, limit)
        if (end === undefined) return stop()
        if (this.isPlace(this.text.slice(at + 1, end - 1))) {
          this.parts.length = count
          this.parts.push({ start: at, end, kind: 'place' })
        }
        at = end
      } else {
        return stop()
      }
    }
  }

  private braces(start: number, limit: number): number | undefined {
    const { text } = this
    // '`' is a template literal, and '{' is a brace or a substitution in a template literal
    const open = ['{']
    let templates = 0
    let templateStart = 0
    /** The last character that is not blank or in a comment */
    let last = start
    let at = start + 1
    const isValueNext = () => BEFORE_VALUE.test(text.slice(Math.max(start, last - 8), last + 1))

    while (at < limit && open.length > 0) {
      const char = text[at]!
      let next = at + 1
      if (open.at(-1) === '`') {
        if (char === '\\') next++
        else if (char === '$' && text[next] === '{') {
          open.push('{')
          next++
        } else if (char === '`') {
          open.pop()
          if (--templates === 0) this.parts.push({ start: templateStart, end: next, kind: 'code' })
        }
      } else if (/\s/.test(char)) {
        at = next
        continue
      } else if (
        char === '/' &&
        (text[next] === '*' || (text[next] === '/' && text[last] !== ':'))
      ) {
        const end = text[next] === '*' ? this.next('*/', next + 1) + 2 : this.next('\n', next)
        if (end > limit) break
        if (templates === 0) this.parts.push({ start: at, end, kind: 'code' })
        at = end
        continue
      } else if (char === '{') {
        open.push('{')
      } else if (char === '}') {
        open.pop()
      } else if ((char === '"' || char === "'") && isValueNext()) {
        const string = this.match(STRING, at)
        if (string) {
          next = at + string.length
          if (templates === 0) this.parts.push({ start: at, end: next, kind: 'string' })
        } else {
          this.readsLeft -= this.next('\n', at) - at
          if (this.readsLeft < 0) break
        }
      } else if (char === '`' && isValueNext()) {
        open.push('`')
        if (templates++ === 0) templateStart = at
      }
      last = next - 1
      at = next
    }
    this.readsLeft -= at - start
    return open.length === 0 && at <= limit ? at : undefined
  }
}

/** Finds the parts of the text that are code or strings, in their order and from `from` on */
export function findCode(
  text: string,
  from = 0,
  isPlace: (name: string) => boolean = () => false
): CodePart[] {
  return new CodeFinder(text, from, isPlace).find()
}

/**
 * Replaces code and the text of strings with characters that no tag, prop or place has. Each other
 * character keeps its place.
 */
export function maskCode(text: string, from = 0): string {
  let result = ''
  let position = 0
  for (const { start, end, kind } of findCode(text, from)) {
    const quote = kind === 'code' ? 0 : 1
    result += text.slice(position, start + quote) + '\0'.repeat(end - start - 2 * quote)
    position = end - quote
  }
  return result + text.slice(position)
}

/** Starts a mark. Where a text has this character itself, a mark stands for it. */
const MARK = '\uE000'
const MARKS = /\uE000(\d+);/g

/** A page in which marks stand for the code and strings, so that only the rest is rendered */
export class HeldPage {
  readonly text: string
  /** The first one makes the mark of this character the same everywhere */
  private readonly held: string[] = [MARK]

  /**
   * @param fill - Puts the values in the places of a text, each as `asText` returns it
   * @param isPlace - Tells the names of the values
   */
  constructor(
    body: string,
    fill: (text: string, asText?: (value: string) => string) => string,
    isPlace: (name: string) => boolean
  ) {
    let text = ''
    let position = 0
    for (const { start, end, kind } of findCode(body, 0, isPlace)) {
      let part = body.slice(start, end)
      if (kind === 'place') part = fill(part)
      if (kind === 'attribute' && part.includes('{')) {
        const quote = part[0]!
        const value = fill(part.slice(1, -1))
        part = quote + value.replaceAll(quote, quote === '"' ? '&quot;' : '&#39;') + quote
      }
      text += this.withoutMarks(body.slice(position, start)) + this.hold(part)
      position = end
    }
    text += this.withoutMarks(body.slice(position))
    this.text = fill(text, (value) => this.withoutMarks(value))
  }

  /** Returns a mark for a text that is ready */
  hold(text: string): string {
    return `${MARK}${this.held.push(text) - 1};`
  }

  /** A text from elsewhere, in which nothing looks like a mark */
  private withoutMarks(text: string): string {
    return text.includes(MARK) ? text.replaceAll(MARK, `${MARK}0;`) : text
  }

  /** Puts the held texts back in the places of their marks */
  restore(text: string): string {
    return text.replace(MARKS, (_, index) => this.held[index]!)
  }

  /**
   * Holds the code and strings in what a renderer returned, so that no component is read from them
   *
   * @param result - What the renderer returned
   * @param strings - Those in the props of the component, from `findStrings()`
   * @param held - The children of the component, with the marks for their code
   */
  holdResult(result: unknown, strings: PropStrings, held?: string): string {
    const source = String(result)
    const children = this.readChildren(held ?? this.withoutMarks(strings.children))
    let text = ''
    let position = 0
    for (const { start, end } of findTexts(source, strings, children)) {
      text += this.withoutMarks(source.slice(position, start)) + this.hold(source.slice(start, end))
      position = end
    }
    return text + this.withoutMarks(source.slice(position))
  }

  /** Puts the code back in the children, and finds where it is */
  private readChildren(held: string): Children {
    let text = ''
    let position = 0
    const code: TextRange[] = []
    const parts = new Set<string>()
    for (const match of held.matchAll(MARKS)) {
      const part = this.held[Number(match[1])]!
      text += held.slice(position, match.index)
      if (/[<>]/.test(part)) {
        code.push({ start: text.length, end: text.length + part.length })
        // The value of a prop can look like a tag of the page. With the `=` before it, it does not.
        const before = /^[`~"'\\/]/.test(part) ? '' : /\S?\s*$/.exec(text.slice(-20))![0]
        parts.add(before + part)
      }
      text += part
      position = match.index + match[0].length
    }
    return { text: text + held.slice(position), code, parts }
  }
}
