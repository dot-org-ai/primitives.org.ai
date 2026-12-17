type Parsers = Record<string, (source: string) => unknown>
type Declarations<P extends Parsers> = { [K in keyof P]: ReturnType<P[K]> }

/**
 * Opt in to a controlled Feature description. A host supplies one reader for
 * each required section. Standard Gherkin remains the outer syntax and the
 * runtime never imports a parser named by a document.
 */
export function parseDeclarations<P extends Parsers>(
  description: string,
  parsers: P
): Declarations<P> {
  const blocks = new Map<string, string[]>()
  let current: string[] | undefined
  let indent: number | undefined
  const lines = description.split(/\r\n?|\n/)
  for (const [i, raw] of lines.entries()) {
    if (!raw.trim()) {
      current?.push('')
      continue
    }
    const at = 'Feature description line ' + (i + 1)
    const spaces = raw.length - raw.trimStart().length
    if (/^\s*\t/.test(raw)) throw new Error(at + ': use spaces for indentation')
    indent ??= spaces
    if (spaces > indent && current) {
      current.push(raw.slice(indent).trimEnd())
      continue
    }
    const name = /^([A-Za-z][\w -]*):$/.exec(raw.trim())?.[1]
    if (spaces !== indent || !name || !Object.hasOwn(parsers, name)) {
      throw new Error(at + ': unexpected declaration ' + raw.trim())
    }
    if (blocks.has(name)) throw new Error(at + ': duplicate section ' + name)
    current = []
    blocks.set(name, current)
  }

  const entries = Object.entries(parsers).map(([name, parse]) => {
    const body = blocks.get(name) ?? []
    const content = body.filter((line) => line.trim())
    if (!content.length) throw new Error('Missing or empty section ' + name)
    // Remove only the shared indentation. A vocabulary may need nested blocks.
    const margin = content.reduce(
      (min, line) => Math.min(min, line.length - line.trimStart().length),
      Infinity
    )
    const text = body
      .map((line) => line.slice(margin))
      .join('\n')
      .trim()
    return [name, parse(text)] as const
  })
  return Object.fromEntries(entries) as Declarations<P>
}
