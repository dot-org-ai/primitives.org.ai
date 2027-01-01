import { at, canonicalize, minutesOf, parseOperation, type Problem } from '@graphdl/core/definition'
import { compareOffers } from 'business-as-code/offer'
import { ACCESS, type ProductOperation, type ProductSource } from 'digital-products/definition'
import type { StartupDefinition } from './definition.js'

const same = (a: unknown, b: unknown) => canonicalize(a) === canonicalize(b)

interface Operation extends ProductOperation {
  readonly path: string
  /** The type that the operation is on, whose fields its inputs are. */
  readonly type: string
  /** Whether each input is optional. */
  readonly inputs: ReadonlyMap<string, boolean>
  readonly source: ProductSource | undefined
}

/** The operations of a valid definition, by id. */
function operationsOf({ product }: StartupDefinition): Map<string, Operation> {
  return new Map(
    Object.entries(product.operations).map(([label, operation]) => {
      const { id, type, inputs } = parseOperation(label)!
      return [
        id,
        {
          ...operation,
          path: at('product.operations', label),
          type,
          inputs: new Map(inputs.map(({ name, optional }) => [name, optional])),
          source: operation.steps ? undefined : product.sources[type],
        },
      ]
    })
  )
}

/** The fields of a type that the next definition removes or changes. */
function lostFields(previous: StartupDefinition, next: StartupDefinition, type: string): string[] {
  const after = next.types[type] ?? {}
  return Object.entries(previous.types[type] ?? {})
    .filter(([name, field]) => !Object.hasOwn(after, name) || !same(field, after[name]))
    .map(([name]) => name)
}

/** The inputs that a caller must change: no longer taken, or needed from now on. */
function lostInputs(before: Operation, after: Operation): string[] {
  return [
    ...[...before.inputs.keys()].filter((name) => !after.inputs.has(name)),
    ...[...after.inputs]
      .filter(([name, optional]) => !optional && before.inputs.get(name) !== false)
      .map(([name]) => name),
  ]
}

/** The inputs that both take, with the type of each before and after if that differs. */
function retypedInputs(
  previous: StartupDefinition,
  next: StartupDefinition,
  before: Operation,
  after: Operation
): [name: string, was: string, is: string][] {
  return [...before.inputs.keys()]
    .filter((name) => after.inputs.has(name))
    .map((name): [string, string, string] => [
      name,
      plain(previous.types[before.type]![name]!),
      plain(next.types[after.type]![name]!),
    ])
    .filter(([, was, is]) => was !== is)
}

/** A field type without its `?`. */
const plain = (field: string) => field.replace('?', '')

/** What is wrong with publishing one valid definition in place of another. */
export function compareDefinitions(
  previous: StartupDefinition,
  next: StartupDefinition
): Problem[] {
  if (same(previous, next)) return []
  const problems: Problem[] = []
  const add = (code: string, path: string, message: string) =>
    problems.push({ code, path, message })

  if (next.$id !== previous.$id) {
    add('id-changed', '$id', `Write ${previous.$id}. It never changes. \`name\` and \`host\` can.`)
  }
  const { release, version } = previous.product
  if (next.product.release <= release) {
    const message = `Write ${release + 1} or higher. The definition changed.`
    add('release-needed', 'product.release', message)
  }
  if (next.product.version < version) {
    add('version-down', 'product.version', `Write ${version} or higher. It never goes down.`)
  }

  const before = operationsOf(previous)
  const after = operationsOf(next)
  if (next.product.version <= version) {
    for (const [path, what] of breaks(previous, next, before, after)) {
      const message = `${what} Undo it, or write ${version + 1} or higher in product.version.`
      add('version-needed', path, message)
    }
  }

  const changed = changedPromises(previous, next, before, after)
  for (const [name, { revision }] of Object.entries(next.offers)) {
    if (Object.hasOwn(previous.offers, name) || revision === 1) continue
    add('revision-skipped', `${at('offers', name)}.revision`, 'Write 1, the first of a new offer.')
  }
  for (const [name, offer] of Object.entries(previous.offers)) {
    const successor = Object.hasOwn(next.offers, name) ? next.offers[name] : undefined
    if (!successor) continue
    const covered = offer.covers.filter((id) => changed.has(id))
    for (const part of ['seller', 'refunds'] as const) {
      if (next.business[part] !== previous.business[part]) covered.push(`business.${part}`)
    }
    problems.push(...compareOffers(offer, successor, at('offers', name), covered))
  }
  return problems
}

type Operations = ReadonlyMap<string, Operation>

/** Each change that can break a caller, as its path and what it does. */
function* breaks(
  previous: StartupDefinition,
  next: StartupDefinition,
  before: Operations,
  after: Operations
): Generator<[path: string, what: string]> {
  for (const type of Object.keys(previous.types)) {
    for (const name of lostFields(previous, next, type)) {
      yield [at(at('types', type), name), 'This removes or changes a field.']
    }
  }
  for (const [id, old] of before) {
    const now = after.get(id)
    if (!now) {
      yield [old.path, 'This removes an operation.']
      continue
    }
    const inputs = lostInputs(old, now)
    if (inputs.length) yield [now.path, `This removes or requires an input: ${inputs.join(', ')}.`]
    if (now.returns !== old.returns) yield [`${now.path}.returns`, 'This changes the result.']
    if (ACCESS.indexOf(now.access) > ACCESS.indexOf(old.access)) {
      yield [`${now.path}.access`, `This tightens the access from "${old.access}".`]
    }
  }
}

/** The operations whose buyers now get something else, also through the steps they take. */
function changedPromises(
  previous: StartupDefinition,
  next: StartupDefinition,
  before: Operations,
  after: Operations
): Set<string> {
  const terms = ({ returns, access, limit, steps, source }: Operation) => {
    const { credit: _, indexes: __, refresh, ...data } = source ?? {}
    const every = refresh && minutesOf(refresh)
    return Object.fromEntries(
      Object.entries({ returns, access, limit, steps, every, ...data }).filter(([, part]) => part)
    )
  }
  const changed = new Set<string>()
  for (const [id, old] of before) {
    const now = after.get(id)
    const kept =
      now &&
      same(terms(old), terms(now)) &&
      !lostInputs(old, now).length &&
      !retypedInputs(previous, next, old, now).length &&
      !lostFields(previous, next, old.returns.replace('[]', '')).length
    if (!kept) changed.add(id)
  }
  // A step can use an operation that has steps, so go on until nothing more changes
  for (let size = -1; size !== changed.size; ) {
    size = changed.size
    for (const [id, { steps }] of before) {
      if (steps?.some(({ use }) => changed.has(use))) changed.add(id)
    }
  }
  return changed
}

/** What a release takes away from the buyers of one operation. */
export interface Loss {
  /** Such as `Post.get`. */
  readonly operation: string
  /** Each thing it takes away, as a sentence. */
  readonly reasons: readonly string[]
}

/** What one valid definition takes away from these operations of another. */
export function lossesOf(
  previous: StartupDefinition,
  next: StartupDefinition,
  covered: ReadonlySet<string>
): Loss[] {
  const after = operationsOf(next)
  return [...operationsOf(previous)]
    .filter(([id]) => covered.has(id))
    .map(([id, old]) => ({
      operation: id,
      reasons: [...reasonsOf(previous, next, old, after.get(id))],
    }))
    .filter(({ reasons }) => reasons.length)
}

function* reasonsOf(
  previous: StartupDefinition,
  next: StartupDefinition,
  old: Operation,
  now: Operation | undefined
): Generator<string> {
  if (!now) return yield 'The operation is removed.'
  const [was, is] = [old.returns, now.returns]
  if (was.endsWith('[]') !== is.endsWith('[]')) yield `The result changes from ${was} to ${is}.`
  const fields = next.types[is.replace('[]', '')]!
  for (const [name, field] of Object.entries(previous.types[was.replace('[]', '')]!)) {
    const left = Object.hasOwn(fields, name) ? fields[name]! : undefined
    if (left === undefined) yield `"${name}" is no longer returned.`
    else if (plain(left) !== plain(field)) {
      yield `"${name}" changes from ${plain(field)} to ${plain(left)}.`
    } else if (left.endsWith('?') && !field.endsWith('?')) yield `"${name}" can be absent.`
  }
  for (const name of lostInputs(old, now)) {
    yield `The input "${name}" is ${now.inputs.has(name) ? 'required' : 'no longer taken'}.`
  }
  for (const [name, was, is] of retypedInputs(previous, next, old, now)) {
    yield `The input "${name}" changes from ${was} to ${is}.`
  }
  if (ACCESS.indexOf(now.access) > ACCESS.indexOf(old.access)) {
    yield `The access changes from ${old.access} to ${now.access}.`
  }
  if (old.limit && now.limit && now.limit < old.limit) {
    yield `The limit falls from ${old.limit} to ${now.limit}.`
  }
}
