/**
 * Finds many texts in another one at once
 *
 * @packageDocumentation
 */

export interface TextRange {
  start: number
  end: number
}

/**
 * The algorithm of Aho and Corasick. It takes the time of the texts and the source together, however
 * many texts there are.
 */
export class TextFinder {
  /** The node behind another one and a character. Node 0 is the start of all texts. */
  private readonly next = new Map<number, number>()
  /** For each node, the one of its longest ending that is the start of a text too */
  private readonly ending: number[] = [0]
  /** For each node, the length of the longest text that ends there, or 0 */
  private readonly longest: number[] = [0]

  constructor(texts: Iterable<string>) {
    const nodes: Array<{ node: number; parent: number; char: number; depth: number }> = []
    for (const text of texts) {
      let node = 0
      for (let depth = 0; depth < text.length; depth++) {
        const char = text.charCodeAt(depth)
        let child = this.child(node, char)
        if (child === undefined) {
          child = this.longest.push(0) - 1
          this.next.set(node * 65536 + char, child)
          nodes.push({ node: child, parent: node, char, depth })
        }
        node = child
      }
      this.longest[node] = text.length
    }
    for (const { node, parent, char, depth } of nodes.sort((a, b) => a.depth - b.depth)) {
      const ending = depth === 0 ? 0 : this.step(this.ending[parent]!, char)
      this.ending[node] = ending
      this.longest[node] ||= this.longest[ending]!
    }
  }

  private child(node: number, char: number): number | undefined {
    return this.next.get(node * 65536 + char)
  }

  private step(from: number, char: number): number {
    for (let node = from; ; node = this.ending[node]!) {
      const child = this.child(node, char)
      if (child !== undefined) return child
      if (node === 0) return 0
    }
  }

  /** Finds the ranges that the texts cover, in their order and without overlaps */
  find(source: string): TextRange[] {
    const ranges: TextRange[] = []
    let node = 0
    for (let at = 0; at < source.length && this.next.size > 0; at++) {
      node = this.step(node, source.charCodeAt(at))
      const length = this.longest[node]!
      if (length > 0) addRange(ranges, { start: at + 1 - length, end: at + 1 })
    }
    return ranges
  }
}

/** Adds a range that does not end before the last one, and joins those that touch it */
function addRange(ranges: TextRange[], range: TextRange): void {
  let { start } = range
  while (ranges.length > 0 && ranges.at(-1)!.end >= start) {
    start = Math.min(start, ranges.pop()!.start)
  }
  ranges.push({ start, end: range.end })
}

/** The same ranges in their order and without overlaps */
export function joinRanges(ranges: TextRange[]): TextRange[] {
  const joined: TextRange[] = []
  for (const range of [...ranges].sort((a, b) => a.end - b.end)) addRange(joined, range)
  return joined
}
