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
  for (const [offer, { seller, delivers, resells }] of Object.entries(offers)) {
    if (resells !== null) {
      check(Object.hasOwn(offers, resells), 'Unknown resold offer')
      check(resells !== offer && offers[resells]!.delivers === delivers, 'Resold promise differs')
    }
    const visit = (current: string, steps: readonly string[], when: readonly string[]) => {
      check(Object.hasOwn(definitions, current), 'Unknown definition')
      check(new Set([delivers, ...steps]).size === steps.length + 1, 'Dependency cycle')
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
