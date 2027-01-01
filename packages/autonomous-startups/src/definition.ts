/**
 * A startup written as one file of data: how to read it, what is wrong with it, what is wrong with
 * a change to it, and its digest. The rules are in `examples/README.md` in the repository.
 *
 * Loads only the checks of the packages that own each part, so it runs in Node and in Workers.
 *
 * @packageDocumentation
 */

import {
  at,
  canonicalize,
  checkData,
  parseOperation,
  parseTypes,
  readData,
  type Checker,
  type Problem,
} from '@graphdl/core/definition'
import { checkOffer, type Offer } from 'business-as-code/offer'
import { checkProduct, type Product } from 'digital-products/definition'
import { isNode, isScalar, isMap, parseDocument, visit } from 'yaml'
import { compareDefinitions } from './definition-change.js'

export type { Problem } from '@graphdl/core/definition'

/** One startup, in format 1. */
export interface StartupDefinition {
  readonly $context: 'https://schema.org.ai'
  readonly $type: 'Startup'
  /** Never changes, unlike `name` and `host`. */
  readonly $id: string
  readonly format: 1
  readonly name: string
  readonly description: string
  readonly host: string
  readonly business: {
    readonly customer: string
    /** An id that the host resolves to a legal seller. */
    readonly seller: string
  }
  /** Fields by type, each written as in `Graph` of `@graphdl/core`. */
  readonly types: Readonly<Record<string, Readonly<Record<string, string | readonly [string]>>>>
  readonly product: Product
  /** How long an unclaimed key works, such as `24 hours`. */
  readonly claim: { readonly within: string }
  /** What each identity can use before it pays. */
  readonly free?: { readonly uses: number; readonly per: 'hour' | 'day' | 'month' | 'once' }
  readonly offers: Readonly<Record<string, Offer>>
}

const PARTS = [
  '$context',
  '$type',
  '$id',
  'format',
  'name',
  'description',
  'host',
  'business',
  'types',
  'product',
  'claim',
  'offers',
] as const

const HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const NAME = /^[a-z][A-Za-z0-9]*$/

/** Returns everything that is wrong with a definition. Any value is safe to pass. */
export function checkDefinition(definition: unknown): Problem[] {
  return checkData(definition, '', (checker, data) => {
    const row = checker.fields(data, '', PARTS, ['free'])
    if (!row) return
    checker.oneOf(row.$context, '$context', ['https://schema.org.ai'])
    checker.oneOf(row.$type, '$type', ['Startup'])
    checker.address(row.$id, '$id')
    checker.oneOf(row.format, 'format', [1])
    checker.text(row.name, 'name')
    checker.text(row.description, 'description')
    if (!matches(row.host, HOST, 253)) {
      checker.add('wrong-value', 'host', 'Write a host name such as "legal-entities.example".')
    }
    if (row.business !== undefined) {
      const business = checker.fields(row.business, 'business', ['customer', 'seller'])
      checker.text(business?.customer, 'business.customer')
      if (!matches(business?.seller, ID, 100)) {
        checker.add('wrong-value', 'business.seller', 'Write an id such as "startups-studio".')
      }
    }
    if (row.types !== undefined) checker.problems.push(...parseTypes(row.types).problems)
    if (row.product !== undefined) checker.problems.push(...checkProduct(row.product, row.types))
    if (row.claim !== undefined) {
      checker.duration(checker.fields(row.claim, 'claim', ['within'])?.within, 'claim.within')
    }
    if (row.free !== undefined) {
      const free = checker.fields(row.free, 'free', ['uses', 'per'])
      checker.whole(free?.uses, 'free.uses')
      checker.oneOf(free?.per, 'free.per', ['hour', 'day', 'month', 'once'])
    }
    checkOffers(checker, row.offers, row.product)
  })
}

const matches = (value: unknown, pattern: RegExp, most: number): boolean =>
  value === undefined || (typeof value === 'string' && value.length <= most && pattern.test(value))

function checkOffers(checker: Checker, offers: unknown, product: unknown): void {
  const declared = (product as { operations?: unknown } | null | undefined)?.operations
  const access = new Map(
    Object.entries(declared ?? {}).map(([label, operation]) => [
      parseOperation(label)?.id,
      (operation as { access?: unknown } | null)?.access,
    ])
  )
  for (const [name, offer, path] of checker.entries(offers, 'offers')) {
    if (!NAME.test(name) || name in Object.prototype) {
      checker.add('wrong-name', path, 'Use letters and digits for an offer: lookups.')
    }
    checker.problems.push(...checkOffer(offer, path))
    const covers = (offer as { covers?: unknown } | null)?.covers
    for (const [index, id] of Array.isArray(covers) ? covers.entries() : []) {
      if (typeof id !== 'string') continue
      const where = at(`${path}.covers`, index)
      if (!access.has(id)) {
        const message = `Add the operation ${id.slice(0, 80)} to the product, or stop selling it.`
        checker.add('unknown-operation', where, message)
      } else if (access.get(id) === 'anyone') {
        const message = `Remove ${id}, or give it the access "key". Nobody pays for "anyone".`
        checker.add('covers-anyone', where, message)
      }
    }
  }
}

/** Longer texts take too long to read if they are hostile. */
const MAX_TEXT = 64_000
const MAX_YAML_PROBLEMS = 20

/**
 * Reads and checks a definition written in YAML or JSON. YAML that can be read in more than one way
 * is refused: anchors, aliases, tags, directives and repeated keys.
 */
export function parseDefinition(text: string): {
  /** Only if there are no problems. */
  definition?: StartupDefinition
  problems: Problem[]
} {
  const { value, problems } = readYaml(text)
  if (!problems.length) problems.push(...checkDefinition(value))
  return problems.length ? { problems } : { definition: value as StartupDefinition, problems }
}

function readYaml(text: unknown): { value?: unknown; problems: Problem[] } {
  const problems: Problem[] = []
  const add = (message: string, offset?: number) => {
    if (problems.length === MAX_YAML_PROBLEMS) return
    const line = offset === undefined ? 0 : (text as string).slice(0, offset).split('\n').length
    problems.push({ code: 'yaml', path: '', message: line ? `Line ${line}: ${message}` : message })
  }
  if (typeof text !== 'string' || text.length > MAX_TEXT) {
    add(`Pass the text of a file of at most ${MAX_TEXT} characters.`)
    return { problems }
  }
  try {
    // The package compares each key with all others, and quotes the text in each error. Both take
    // too long for hostile texts.
    const document = parseDocument(text, {
      uniqueKeys: false,
      stringKeys: true,
      prettyErrors: false,
    })
    for (const { message, pos } of [...document.errors, ...document.warnings]) add(message, pos[0])
    const { yaml, tags } = document.directives
    if (yaml.explicit || Object.keys(tags).length > 1) add('Remove the lines that start with %.')
    visit(document, (_, node) => {
      if (!isNode(node)) return
      const offset = node.range?.[0]
      if (('tag' in node && node.tag) || ('anchor' in node && node.anchor)) {
        add('Write the value itself, without a tag or an anchor.', offset)
      }
      if (!isMap(node)) return
      const keys = new Set<unknown>()
      for (const { key } of node.items) {
        const name = isScalar(key) ? key.value : key
        if (keys.has(name)) add('Remove the repeated key.', isNode(key) ? key.range?.[0] : offset)
        keys.add(name)
      }
    })
    return problems.length ? { problems } : { value: document.toJS({ maxAliasCount: 0 }), problems }
  } catch {
    add('Write valid YAML or JSON. This text cannot be read.')
    return { problems }
  }
}

/**
 * Returns what is wrong with publishing `next` in place of `previous`. If either is invalid, it
 * returns only what is wrong with that.
 */
export function checkChange(previous: unknown, next: unknown): Problem[] {
  // Copies, so that the values compared are those that were checked
  const [before, after] = [readData(previous), readData(next)]
  const wrong = ({ data, problems }: typeof before) =>
    problems.length ? problems : checkDefinition(data)
  const invalid = [
    ...wrong(before).map((problem) => ({
      ...problem,
      path: problem.path ? `previous.${problem.path}` : 'previous',
    })),
    ...wrong(after),
  ]
  if (invalid.length) return invalid
  return compareDefinitions(before.data as StartupDefinition, after.data as StartupDefinition)
}

/**
 * The SHA-256 of the definition, as `sha256:<hex>`. The order of fields and the way the file is
 * written do not change it; the order of lists does. Rejects for a value that is not plain data,
 * which `checkDefinition` reports.
 */
export async function digest(definition: StartupDefinition): Promise<string> {
  const { data, problems } = readData(definition)
  const [problem] = problems
  if (problem) throw new TypeError(`No digest: ${problem.path} ${problem.message}`)
  const bytes = new TextEncoder().encode(canonicalize(data))
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return 'sha256:' + Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('')
}
