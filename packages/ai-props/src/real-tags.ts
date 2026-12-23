/**
 * Tells the tags of a page from those in its code and in props, in what a renderer returned
 *
 * @packageDocumentation
 */

import { TextFinder, joinRanges, type TextRange } from './text-finder.js'

/** A component starts with a capital letter from A to Z. The other characters are those of JSX. */
export const COMPONENT_NAME_PART = String.raw`[\p{ID_Continue}$.:\-]`
const TAG = new RegExp(`<(/?)([A-Z]${COMPONENT_NAME_PART}*)[^<>]*>?`, 'gu')
const ESCAPED_TAG = new RegExp(`&(?:lt|#0*60|#[xX]0*3[cC]);/?([A-Z]${COMPONENT_NAME_PART}*)`, 'gu')

/** The most characters of props that are searched for in each element */
const MAX_SEARCHED = 1_000_000

/** Characters for the `<` and `>` of code, which start and end no tag */
const HIDDEN: Record<string, string> = { '<': '\u0001', '>': '\u0002' }

/** The children of a component, and which of their text is code */
export interface Children {
  text: string
  code: TextRange[]
  /** The texts of the code, to find it again */
  parts: Set<string>
}

/** The strings in the props of a component that have a tag */
export interface PropStrings {
  names: Names
  /** Finds the strings, if they are not too long for that */
  finder: TextFinder | undefined
  /** The children that the caller gave as a prop. They are content, not a string. */
  children: string
}

/** Names of tags. A name that was cut is one of them too. */
class Names {
  private readonly sorted: string[]

  constructor(names: Iterable<string>) {
    this.sorted = [...new Set(names)].sort()
  }

  get isEmpty(): boolean {
    return this.sorted.length === 0
  }

  has(name: string): boolean {
    let low = 0
    let high = this.sorted.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (this.sorted[middle]! < name) low = middle + 1
      else high = middle
    }
    return this.sorted[low]?.startsWith(name) ?? false
  }
}

const namesIn = (text: string) => Array.from(text.matchAll(TAG), (match) => match[2]!)

/** The names of the tags that start in these ranges. Of `\<A />`, only the start is code. */
function namesFrom(text: string, ranges: TextRange[]): string[] {
  let i = 0
  const names: string[] = []
  for (const { index, 2: name } of text.matchAll(TAG)) {
    while (i < ranges.length && ranges[i]!.end <= index) i++
    if (i < ranges.length && ranges[i]!.start <= index) names.push(name!)
  }
  return names
}

/** The id of a tag without its other one */
const ALONE = -1

/** An element with its content, or a tag without its other one */
interface Element {
  name: string
  /** The same for elements with the same tag and content, or `ALONE` */
  id: number
  tags: TextRange[]
}

/** The text without what a renderer of Markdown changes: marks, blanks, quotes and escaped characters */
function plain(text: string): string {
  return text
    .replace(/<\/?(?!script|style)[a-z][a-z0-9]*>/g, '')
    .replace(/^[ \t]*(?:[-+>]|#{1,6}|\d{1,9}[.)])(?=[ \t])/gm, '')
    .replace(/&(?:lt|#0*60|#[xX]0*3[cC]);/g, HIDDEN['<']!)
    .replace(/&(?:gt|#0*62|#[xX]0*3[eE]);/g, HIDDEN['>']!)
    .replace(/&(?:quot|apos|#0*3[49]|#[xX]0*2[27]);|["'“”‘’`*_~\s]+/g, '')
    .replace(/&amp;/g, '&')
    .replace(/\0/g, ' ')
}

/** The text of a tag, with the same blanks and quotes however it was written */
const plainTag = (tag: string) =>
  tag
    .replace(/["'“”‘’]/g, '"')
    .replace(/[\s\0]+/g, ' ')
    .replace(/ (?=\/?>$)/, '')

/**
 * Finds the elements of components, in linear time also if they are in each other
 *
 * @param ids - The ids by the tag and the content. An element in the content stands there with its id.
 */
function findElements(source: string, code: TextRange[], ids: Map<string, number>): Element[] {
  let text = ''
  let position = 0
  for (const { start, end } of code) {
    text += source.slice(position, start)
    text += source.slice(start, end).replace(/[<>]/g, (char) => HIDDEN[char]!)
    position = end
  }
  text += source.slice(position)

  const elements: Element[] = []
  const open: Array<{ name: string; tag: string; range: TextRange; content: string[] }> = []
  const counts = new Map<string, number>()
  const addTo = (part: string) => open.at(-1)?.content.push(part)
  const add = (name: string, key: string | undefined, tags: TextRange[]) => {
    let id = ALONE
    if (key !== undefined) {
      id = ids.get(key) ?? ids.size
      ids.set(key, id)
    } else if (open.length > 0) {
      // No other content is the same as one with this tag
      ids.set(`\0${ids.size}`, ids.size)
    }
    elements.push({ name, id, tags })
    if (open.length > 0) addTo(`\0${id === ALONE ? ids.size - 1 : id}\0`)
  }

  position = 0
  for (const match of text.matchAll(TAG)) {
    const { index: start, 0: tag, 1: slash, 2: name = '' } = match
    const range = { start, end: start + tag.length }
    if (open.length > 0) addTo(plain(text.slice(position, start)))
    position = range.end
    if (!tag.endsWith('>')) {
      add(name, undefined, [range])
    } else if (!slash && tag.endsWith('/>')) {
      add(name, plainTag(tag), [range])
    } else if (!slash) {
      open.push({ name, tag, range, content: [] })
      counts.set(name, (counts.get(name) ?? 0) + 1)
    } else if (!counts.get(name) || tag.slice(name.length + 2, -1).trim() !== '') {
      add(name, undefined, [range])
    } else {
      for (let last = open.pop()!; ; last = open.pop()!) {
        counts.set(last.name, counts.get(last.name)! - 1)
        if (last.name === name) {
          add(name, `${plainTag(last.tag)}\0${last.content.join('')}`, [last.range, range])
          break
        }
        add(last.name, undefined, [last.range])
      }
    }
  }
  while (open.length > 0) {
    const { name, range } = open.pop()!
    add(name, undefined, [range])
  }
  return elements
}

function count<Key>(counts: Map<Key, number>, keys: Iterable<Key>, step = 1): void {
  for (const key of keys) counts.set(key, (counts.get(key) ?? 0) + step)
}

const escapedNamesIn = (text: string) =>
  Array.from(text.matchAll(ESCAPED_TAG), (match) => match[1]!)

/**
 * Finds the code of the children and the tags that are no tags of the page in what a renderer returned,
 * however often, in any order and also if the renderer changed them.
 *
 * A tag with a name that is also in the code or in a prop could be from there. It is only a tag of the
 * page if the children have the same element, with the same content, and not more of them.
 */
export function findTexts(source: string, strings: PropStrings, children: Children): TextRange[] {
  const { text: whole, code, parts } = children
  if (code.length === 0 && strings.names.isEmpty) return []

  // In the children as they were, it is known what is code and what is not
  const ranges: TextRange[] = []
  const others: TextRange[] = []
  const text = whole.trim()
  const blanks = whole.length - whole.trimStart().length
  let from = 0
  for (const at of findCopies(source, text, strings)) {
    others.push({ start: from, end: at })
    for (const { start, end } of code) {
      ranges.push({ start: at + start - blanks, end: at + end - blanks })
    }
    from = at + text.length
  }
  const hasCopy = from > 0
  others.push({ start: from, end: source.length })
  if (!others.some(({ start, end }) => source.slice(start, end).includes('<'))) {
    return joinRanges(ranges)
  }

  // Elsewhere, the code is found by its text
  const inCode = new Map<string, number>()
  count(inCode, namesFrom(whole, code))
  const codeNames = new Names(inCode.keys())
  // The code that is there, also as HTML, says how often the renderer returned the children
  const shown = new Map<string, number>()
  const finder = new TextFinder(parts)
  for (const { start, end } of others) {
    const other = source.slice(start, end)
    const found = finder.find(other)
    for (const range of found) {
      ranges.push({ start: start + range.start, end: start + range.end })
    }
    count(shown, namesFrom(other, found))
    count(shown, escapedNamesIn(other))
  }
  if (!hasCopy) count(shown, escapedNamesIn(whole), -1)

  const ids = new Map<string, number>()
  const real = new Map<number, number>()
  count(
    real,
    findElements(whole, code, ids).map(({ id }) => id)
  )
  real.delete(ALONE)
  let other = 0
  const isOther = ({ start }: TextRange) => {
    while (others[other]!.end <= start) other++
    return others[other]!.start <= start
  }
  const known = new Set<TextRange>()
  const elements = findElements(source, joinRanges(ranges), ids)
  const tags = elements.flatMap((element) => element.tags).sort((a, b) => a.start - b.start)
  for (const tag of tags) if (!isOther(tag)) known.add(tag)

  const unknown = elements.filter((element) => element.tags.some((tag) => !known.has(tag)))
  const returned = new Map<number, number>()
  count(
    returned,
    unknown.map(({ id }) => id)
  )
  for (const { name, id, tags } of unknown) {
    const isInProps = strings.names.has(name)
    if (!isInProps && !codeNames.has(name)) continue
    const codes = inCode.get(name) ?? 0
    // Code in a prop would count too, so it says nothing then
    const times = isInProps || codes === 0 ? 0 : (shown.get(name) ?? 0) / codes
    const most = (real.get(id) ?? 0) * Math.max(hasCopy ? 0 : 1, times)
    if (returned.get(id)! > most) {
      ranges.push(...tags.filter((tag) => !known.has(tag)))
    }
  }
  return joinRanges(ranges)
}

/** Where the whole children are, but not where they can be the text of a prop or a part of it */
function findCopies(source: string, text: string, { names, finder }: PropStrings): number[] {
  const copies: number[] = []
  let isLikeProp = false
  if (text === '') return copies
  const isInProps = !names.isEmpty && namesIn(text).some((name) => names.has(name))
  if (isInProps && !finder) return copies
  const props = isInProps ? finder!.find(source) : []
  let i = 0
  for (let at = source.indexOf(text); at >= 0; ) {
    const end = at + text.length
    while (i < props.length && props[i]!.end < end) i++
    const prop = props[i]
    const isInProp = prop !== undefined && prop.start <= at
    const isPart = isInProp && prop.end - prop.start > text.length
    isLikeProp ||= isInProp && !isPart
    if (!isPart) copies.push(at)
    at = source.indexOf(text, isPart ? Math.max(at + 1, prop.end - text.length + 1) : end)
  }
  return isLikeProp && copies.length > 1 ? [] : copies
}

/**
 * Finds the strings in props that a tag could be read from, also in lists and objects
 *
 * @param props - All props of the component, also those that the caller gave
 * @param isInPage - Whether the page has a prop `children`, which is a string like the other ones
 */
export function findStrings(props: Record<string, unknown>, isInPage: boolean): PropStrings {
  const { children, ...others } = props
  const strings = new Set<string>()
  const objects = new Set<object>()
  const add = (value: unknown) => {
    if (typeof value === 'string') {
      if (/<\/?[A-Z]/.test(value)) strings.add(value).add(value.trim())
    } else if (typeof value === 'object' && value !== null && !ArrayBuffer.isView(value)) {
      objects.add(value)
    }
  }
  add(isInPage ? props : others)
  // A set also goes on with the objects that are added, and takes a loop only once
  for (const object of objects) {
    try {
      if (Array.isArray(object) || object instanceof Set) {
        for (const value of object) add(value)
      } else if (object instanceof Map) {
        for (const [key, value] of object) {
          add(key)
          add(value)
        }
      } else {
        for (const key of Object.keys(object)) {
          add(key)
          // A getter is not called
          add(Object.getOwnPropertyDescriptor(object, key)?.value)
        }
      }
    } catch {
      // A proxy can refuse to be read. The renderer cannot read it either.
    }
  }
  const length = [...strings].reduce((sum, string) => sum + string.length, 0)
  return {
    names: new Names([...strings].flatMap(namesIn)),
    finder: length <= MAX_SEARCHED ? new TextFinder(strings) : undefined,
    children: !isInPage && typeof children === 'string' ? children : '',
  }
}
