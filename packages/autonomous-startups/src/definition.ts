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
  Checker,
  minutesOf,
  parseOperation,
  parseTypes,
  readData,
  type Problem,
} from '@graphdl/core/definition'
import { checkOffer, type Offer } from 'business-as-code/offer'
import { checkProduct, type Product } from 'digital-products/definition'
import { isNode, isScalar, isMap, parseDocument, visit } from 'yaml'
import { compareDefinitions, lossesOf, type Loss } from './definition-change.js'

export type { Problem } from '@graphdl/core/definition'
export type { Loss } from './definition-change.js'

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
    /** Where a buyer gets help: an email or https address. */
    readonly support?: string
    /** When a buyer gets money back, in one sentence. */
    readonly refunds?: string
  }
  /** Fields by type: `string`, `int`, `number`, `boolean`, `date`, `datetime` or `url`, and `?`. */
  readonly types: Readonly<Record<string, Readonly<Record<string, string>>>>
  readonly product: Product
  /** How long an unclaimed key works, such as `24 hours`. At most 30 days. */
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
const NAME = /^[a-z][A-Za-z0-9]{0,63}$/
const MAILBOX = /^[A-Za-z0-9._+-]{1,64}$/
const FIELD_TYPE = /^(?:string|int|number|boolean|date|datetime|url)\??$/

/** Returns everything that is wrong with a definition. Any value is safe to pass. */
export function checkDefinition(definition: unknown): Problem[] {
  return checkData(definition, '', (checker, data) => {
    const row = checker.fields(data, '', PARTS, ['free'])
    if (!row) return
    checker.oneOf(row.$context, '$context', ['https://schema.org.ai'])
    checker.oneOf(row.$type, '$type', ['Startup'])
    checker.address(row.$id, '$id')
    if (typeof row.$id === 'string' && matchesAddress(row.$id)) {
      if (row.$id.length > 256) checker.add('too-long', '$id', 'Write at most 256 characters.')
      if (/[?#@\\]/.test(row.$id)) {
        checker.add('wrong-value', '$id', 'Write an address without ?, #, @ and \\.')
      }
    }
    checker.oneOf(row.format, 'format', [1])
    checker.text(row.name, 'name')
    checker.text(row.description, 'description', 21)
    if (!matches(row.host, HOST, 253)) {
      checker.add('wrong-value', 'host', 'Write a host name such as "legal-entities.example".')
    }
    if (row.business !== undefined) {
      const business = checker.fields(
        row.business,
        'business',
        ['customer', 'seller'],
        ['support', 'refunds']
      )
      checker.text(business?.customer, 'business.customer')
      checker.text(business?.refunds, 'business.refunds')
      checkSupport(checker, business?.support)
      if (!matches(business?.seller, ID, 100)) {
        checker.add('wrong-value', 'business.seller', 'Write an id such as "startups-studio".')
      }
    }
    const types = checkTypes(checker, row.types)
    if (row.product !== undefined) checker.problems.push(...checkProduct(row.product, types))
    if (row.claim !== undefined) {
      const within = checker.fields(row.claim, 'claim', ['within'])?.within
      checker.duration(within, 'claim.within')
      if (typeof within === 'string' && minutesOf(within) > minutesOf('30 days')) {
        checker.add('too-long', 'claim.within', 'Write at most 30 days.')
      }
    }
    if (row.free !== undefined) {
      const free = checker.fields(row.free, 'free', ['uses', 'per'])
      checker.whole(free?.uses, 'free.uses')
      checker.oneOf(free?.per, 'free.per', ['hour', 'day', 'month', 'once'])
    }
    checkOffers(checker, row.offers, row.product, row.free !== undefined)
  })
}

const matches = (value: unknown, pattern: RegExp, most: number): boolean =>
  value === undefined || (typeof value === 'string' && value.length <= most && pattern.test(value))

function checkSupport(checker: Checker, value: unknown): void {
  if (typeof value === 'string' && !value.includes('/')) {
    const [mailbox, host, ...rest] = value.split('@')
    if (!rest.length && matches(mailbox, MAILBOX, 64) && host && matches(host, HOST, 253)) return
  } else if (value === undefined || matchesAddress(value)) return
  const message = 'Write an email address, or an address that starts with https://.'
  checker.add('wrong-value', 'business.support', message)
}

function matchesAddress(value: unknown): boolean {
  const checker = new Checker()
  checker.address(value, '')
  return !checker.problems.length
}

/**
 * Checks the types, and returns them for the check of the product. There, `json` stands for a field
 * that is reported here.
 */
function checkTypes(checker: Checker, types: unknown): unknown {
  if (types === undefined) return undefined
  const { problems } = parseTypes(types)
  checker.problems.push(...problems)
  if (problems.some(({ path }) => path === 'types')) return types
  const reported = new Set(problems.map(({ path }) => path))
  const names = new Set<string>()
  const checked: [string, unknown][] = []
  for (const [type, fields] of Object.entries(types as object)) {
    const path = at('types', type)
    if (names.has(type.toLowerCase())) {
      checker.add('similar-name', path, 'Use a name that differs in more than capitals.')
    }
    names.add(type.toLowerCase())
    if (reported.has(path)) {
      checked.push([type, fields])
      continue
    }
    const plain = Object.entries(fields as object).map(([name, field]) => {
      if (typeof field === 'string' && FIELD_TYPE.test(field)) return [name, field]
      if (!reported.has(at(path, name))) {
        const message =
          'Write string, int, number, boolean, date, datetime or url, with ? if it can be absent. ' +
          'Other types are reserved.'
        checker.add('reserved-type', at(path, name), message)
      }
      return [name, 'json']
    })
    checked.push([type, Object.fromEntries(plain)])
  }
  return Object.fromEntries(checked)
}

function checkOffers(checker: Checker, offers: unknown, product: unknown, free: boolean): void {
  const declared = (product as { operations?: unknown } | null | undefined)?.operations
  const access = new Map<string | undefined, unknown>()
  const unreachable = new Map<string | undefined, string>()
  for (const [label, operation] of Object.entries(declared ?? {})) {
    const id = parseOperation(label)?.id
    const needed = (operation as { access?: unknown } | null)?.access
    access.set(id, needed)
    if (id && (needed === 'key' || needed === 'account')) unreachable.set(id, label)
  }
  let currency: unknown
  for (const [name, offer, path] of checker.entries(offers, 'offers')) {
    if (!NAME.test(name) || name in Object.prototype) {
      const message = 'Use at most 64 letters and digits for an offer: lookups.'
      checker.add('wrong-name', path, message)
    }
    checker.problems.push(...checkOffer(offer, path))
    const { covers, price } = (offer as { covers?: unknown; price?: unknown } | null) ?? {}
    const paid = (price as { currency?: unknown } | null | undefined)?.currency
    currency ??= paid
    if (typeof paid === 'string' && typeof currency === 'string' && paid !== currency) {
      const message = `Write "${currency.slice(0, 3)}". All offers use one currency.`
      checker.add('mixed-currency', `${path}.price.currency`, message)
    }
    for (const [index, id] of Array.isArray(covers) ? covers.entries() : []) {
      if (typeof id !== 'string') continue
      unreachable.delete(id)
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
  if (free || offers === undefined) return
  for (const [id, label] of unreachable) {
    const message = `Cover ${id} with an offer, add \`free\`, or give it the access "anyone".`
    checker.add('unreachable', at('product.operations', label), message)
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
 * Names the operations from which `next` takes something away that a buyer may use, and what. A host
 * publishes such a release only when no live purchase covers the operation. By default it looks at
 * what the offers of `previous` cover. Pass what live purchases cover if that is more, such as after
 * an offer was removed. Throws if either definition is not valid.
 */
export function takenAway(
  previous: StartupDefinition,
  next: StartupDefinition,
  covered: Iterable<string> = Object.values(previous.offers).flatMap(({ covers }) => covers)
): Loss[] {
  const [problem] = [...checkDefinition(previous), ...checkDefinition(next)]
  if (problem) throw new TypeError(`Not a valid definition: ${problem.path}: ${problem.message}`)
  return lossesOf(previous, next, new Set(covered))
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
