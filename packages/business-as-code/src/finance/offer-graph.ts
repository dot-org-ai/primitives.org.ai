import { check, dictionary, fields, list, nullable, parse, ref } from './wire.js'

export interface OfferedDefinition {
  /** Definition revisions needed to deliver this one. A condition makes the step optional. */
  readonly uses: readonly { readonly definition: string; readonly when: string | null }[]
}

export interface CatalogOffer {
  readonly seller: string
  /** The definition revision this offer promises. */
  readonly delivers: string
  /** The supplier offer being resold. Null when the seller stands behind its own delivery. */
  readonly resells: string | null
}

export interface OfferGraph {
  readonly definitions: Readonly<Record<string, OfferedDefinition>>
  readonly offers: Readonly<Record<string, CatalogOffer>>
}

export interface OfferPath {
  readonly offer: string
  readonly seller: string
  /** Empty when the offer promises the definition itself. */
  readonly steps: readonly string[]
  readonly when: readonly string[]
  /** Set only when selling this offer needs a supplier's resale grant. */
  readonly resells: string | null
}

const graph$ = fields({
  definitions: dictionary(fields({ uses: list(fields({ definition: ref, when: nullable(ref) })) })),
  offers: dictionary(fields({ seller: ref, delivers: ref, resells: nullable(ref) })),
})

/**
 * Find every offer that promises or depends on one definition revision. A technical
 * dependency is a path with steps. It never creates or implies resale authority.
 */
export function offersUsing(graph: OfferGraph, definition: string): readonly OfferPath[] {
  const { definitions, offers } = parse(graph, graph$, 'graph')
  check(Object.hasOwn(definitions, definition), 'Unknown definition')
  const found: OfferPath[] = []
  /** Whether each definition leads to the wanted one. Null while still being followed. */
  const leads = new Map<string, boolean | null>()
  const reaches = (current: string): boolean => {
    const known = leads.get(current)
    check(known !== null, 'Dependency cycle')
    if (known !== undefined) return known
    check(Object.hasOwn(definitions, current), 'Unknown definition')
    leads.set(current, null)
    const below = definitions[current]!.uses.map((next) => reaches(next.definition))
    const result = current === definition || below.includes(true)
    leads.set(current, result)
    return result
  }
  /** Offers whose resale chain ends with a seller that delivers. */
  const sourced = new Set<string>()
  for (const [offer, { seller, delivers, resells }] of Object.entries(offers)) {
    const chain = new Set([offer])
    for (let next = resells; next !== null && !sourced.has(next); next = offers[next]!.resells) {
      check(Object.hasOwn(offers, next), 'Unknown resold offer')
      // Someone in the chain must stand behind the delivery.
      check(!chain.has(next), 'Circular resale claim')
      check(offers[next]!.delivers === delivers, 'Resold promise differs')
      chain.add(next)
    }
    for (const id of chain) sourced.add(id)
    const visit = (current: string, steps: readonly string[], when: readonly string[]) => {
      if (!reaches(current)) return
      if (current === definition) found.push({ offer, seller, steps, when, resells })
      for (const next of definitions[current]!.uses)
        visit(
          next.definition,
          [...steps, next.definition],
          next.when === null ? when : [...when, next.when]
        )
    }
    visit(delivers, [], [])
  }
  return parse(found, () => {}, 'paths')
}
