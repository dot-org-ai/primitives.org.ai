/** Order nodes after everything they link to. Refuse unknown IDs and cycles. */
export function dependencyOrder<T>(
  nodes: ReadonlyMap<string, T>,
  links: (node: T) => readonly string[] | undefined,
  errors: { unknown(id: string): string; cycle(id: string): string }
): Map<string, T> {
  const entered = new Set<string>()
  const ordered = new Map<string, T>()
  function visit(id: string): void {
    if (ordered.has(id)) return
    const node = nodes.get(id)
    if (node === undefined) throw new Error(errors.unknown(id))
    if (entered.has(id)) throw new Error(errors.cycle(id))
    entered.add(id)
    links(node)?.forEach(visit)
    ordered.set(id, node)
  }
  for (const id of nodes.keys()) visit(id)
  return ordered
}
