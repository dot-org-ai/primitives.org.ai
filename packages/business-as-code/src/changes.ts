/**
 * Change and Decision. A Change proposes edits to Things. A Decision says why it was merged or
 * refused, and never changes.
 *
 * This module holds the records and the rules that every store shares. It has no imports. Storing
 * them, previewing a Change, reviewing it and merging field by field stay with the host.
 *
 * @packageDocumentation
 */

/** A Version of a Thing, or of a namespace, as its store names it. Compared for equality only. */
export type Version = string | number

/** The current Version of each Thing, by id. `null` says that a Thing does not exist. */
export type Versions = Readonly<Record<string, Version | null>>

/** What a Change would do to one Thing. */
export interface ChangeEdit {
  readonly thing: string
  /** The Version this edit was drafted against. `null` when the Thing did not exist. */
  readonly base: Version | null
  /** The Thing's data after the merge. `null` deletes it. */
  readonly after: Readonly<Record<string, unknown>> | null
}

export const CHANGE_STATUSES = ['open', 'reviewing', 'merged', 'closed'] as const

export type ChangeStatus = (typeof CHANGE_STATUSES)[number]

/** A proposed edit to Things, reviewed and merged. An instance of the Change Noun. */
export interface Change {
  readonly $id: string
  readonly $type: 'Change'
  readonly name?: string
  readonly status: ChangeStatus
  /** The namespace's Version when the Change opened. */
  readonly base: Version
  readonly edits: readonly ChangeEdit[]
  /** Who opened it. */
  readonly proposedBy?: string
  /** The Things whose base Version had moved when a merge was last tried. */
  readonly conflicts?: readonly string[]
  /** The Decision that merged or refused it. */
  readonly decision?: string
  /** The Change that this one undoes. */
  readonly reverts?: string
}

/** Why a Change was merged or refused. An instance of the Decision Noun, and immutable. */
export interface Decision {
  readonly $id: string
  readonly $type: 'Decision'
  readonly change: string
  readonly outcome: 'merged' | 'refused'
  readonly rationale: string
  /** The Role, Worker or body that decided. */
  readonly decisionMaker: string
  /** ISO 8601. */
  readonly decidedDate: string
  readonly alternatives?: readonly string[]
  /** What must stay true for this Decision to hold. */
  readonly premise?: string
  /** How much rides on it, from 0 to 100. */
  readonly stakes?: number
  readonly conviction?: 'tentative' | 'decided' | 'binding'
  /** The Decision that this one replaces. */
  readonly supersedes?: string
}

export interface OpenChangeInput
  extends Pick<Change, 'name' | 'base' | 'edits' | 'proposedBy' | 'reverts'> {
  readonly id: string
}

export interface DecideChangeInput extends Omit<Decision, '$id' | '$type' | 'change'> {
  readonly id: string
}

export type DecideChangeResult =
  | { readonly status: 'merged' | 'closed'; readonly change: Change; readonly decision: Decision }
  /** The merge would have overwritten newer work, so nothing was decided. */
  | { readonly status: 'reviewing'; readonly change: Change }

function text(value: string, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw Error(`${field} is required`)
  return value
}

/** Propose edits to Things. */
export function openChange(input: OpenChangeInput): Change {
  const { id, name, base, edits, proposedBy, reverts } = input
  if (!edits.length) throw Error('A Change with no edits proposes nothing')
  const things = new Set<string>()
  for (const { thing, base: from, after } of edits) {
    text(thing, 'An edit thing')
    if (things.has(thing)) throw Error(`A Change edits ${thing} twice`)
    if (from === null && after === null) throw Error(`The edit to ${thing} changes nothing`)
    things.add(thing)
  }
  return {
    $id: text(id, 'A Change id'),
    $type: 'Change',
    ...(name !== undefined && { name }),
    status: 'open',
    base,
    edits: edits.map((edit) => ({ ...edit })),
    ...(proposedBy !== undefined && { proposedBy }),
    ...(reverts !== undefined && { reverts }),
  }
}

/**
 * Merge or refuse a Change, and record why.
 *
 * A merge needs the current Version of every Thing the Change edits. If one has moved since the
 * edit was drafted, or is missing from `versions`, the Change goes back to `reviewing` with those
 * Things in `conflicts`, and there is no Decision. Rebase its edits, then decide again.
 *
 * The host applies the edits. It must do so in the transaction that read `versions`.
 *
 * @throws if the Change is already merged or closed, or the Decision is incomplete.
 */
export function decideChange(
  change: Change,
  input: DecideChangeInput,
  versions: Versions = {}
): DecideChangeResult {
  if (change.status === 'merged' || change.status === 'closed') {
    throw Error(`Change ${change.$id} is already ${change.status}`)
  }
  const { id, outcome, rationale, decisionMaker, decidedDate } = input
  const { alternatives, premise, stakes, conviction, supersedes } = input
  if (Number.isNaN(Date.parse(decidedDate))) throw Error('decidedDate is not a date')
  if (stakes !== undefined && !(stakes >= 0 && stakes <= 100)) throw Error('stakes is 0 to 100')
  if (outcome === 'merged' && change.reverts && !supersedes) {
    throw Error(`Change ${change.$id} is a revert, so its Decision supersedes an earlier one`)
  }
  const decision: Decision = Object.freeze({
    $id: text(id, 'A Decision id'),
    $type: 'Decision',
    change: change.$id,
    outcome,
    rationale: text(rationale, 'rationale'),
    decisionMaker: text(decisionMaker, 'decisionMaker'),
    decidedDate,
    ...(alternatives && { alternatives: Object.freeze([...alternatives]) }),
    ...(premise !== undefined && { premise }),
    ...(stakes !== undefined && { stakes }),
    ...(conviction !== undefined && { conviction }),
    ...(supersedes !== undefined && { supersedes }),
  })

  const { conflicts: _, ...rest } = change
  if (outcome === 'refused') {
    return { status: 'closed', change: { ...rest, status: 'closed', decision: id }, decision }
  }
  const conflicts = change.edits.filter((e) => versions[e.thing] !== e.base).map((e) => e.thing)
  if (conflicts.length) {
    return { status: 'reviewing', change: { ...rest, status: 'reviewing', conflicts } }
  }
  return { status: 'merged', change: { ...rest, status: 'merged', decision: id }, decision }
}
