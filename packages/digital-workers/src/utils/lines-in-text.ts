/**
 * The lines that a text does not contain, in their order.
 *
 * It reads the text once for all lines together (Aho-Corasick), so the time grows with the length of
 * the input. `lines.filter((line) => !text.includes(line))` reads it again for each line, which takes
 * minutes for an email that is made for it.
 */
export function linesNotIn(text: string, lines: string[]): string[] {
  // A tree of the lines. Node 0 is the start, and each other one a beginning of a line.
  const children = new Map<number, number>()
  const child = (node: number, code: number) => children.get(node * 0x10000 + code)
  /** The parent and the last character of each node. A parent comes before its children. */
  const parents = [0]
  const codes = [0]
  const ends = lines.map((line) => {
    let node = 0
    for (let i = 0; i < line.length; i++) {
      const code = line.charCodeAt(i)
      let next = child(node, code)
      if (next === undefined) {
        next = parents.push(node) - 1
        codes.push(code)
        children.set(node * 0x10000 + code, next)
      }
      node = next
    }
    return node
  })

  /** For each node, the longest other beginning of a line with which its text ends */
  const shorter = new Uint32Array(parents.length)
  const step = (from: number, code: number): number => {
    let node = from
    for (;;) {
      const next = child(node, code)
      if (next !== undefined) return next
      if (node === 0) return 0
      node = shorter[node]!
    }
  }
  const depths = new Uint32Array(parents.length)
  for (let node = 1; node < parents.length; node++) depths[node] = depths[parents[node]!]! + 1
  // Shorter ones first, because each needs the result of those
  const byDepth = Uint32Array.from(parents.keys()).sort((a, b) => depths[a]! - depths[b]!)
  for (const node of byDepth) {
    if (depths[node]! > 1) shorter[node] = step(shorter[parents[node]!]!, codes[node]!)
  }

  const found = new Uint8Array(parents.length)
  found[0] = 1
  let node = 0
  for (let i = 0; i < text.length; i++) {
    node = step(node, text.charCodeAt(i))
    found[node] = 1
  }
  for (let i = byDepth.length - 1; i > 0; i--) {
    if (found[byDepth[i]!]) found[shorter[byDepth[i]!]!] = 1
  }
  return lines.filter((_, index) => !found[ends[index]!])
}
