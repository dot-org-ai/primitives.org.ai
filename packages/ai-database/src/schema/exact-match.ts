/**
 * What `~>` and `<~` find in a provider without semantic search: a record whose name is equal to the
 * hint, or any of its texts if its type declares no name.
 *
 * A record that only contains the hint is not a match, because nothing in the result would show the
 * doubt: `India` is in "British Indian Ocean Territory", and `Finance` in "Not suited for Finance".
 * For the same reason a skill of the category `Finance` is not the skill `Finance`.
 *
 * @packageDocumentation
 */

import type { ParsedEntity, ParsedSchema } from '../types.js'
import type { DBProvider } from './provider.js'
import { readType } from './recorded-writes.js'
import { isPromptField } from './resolve.js'

type Row = Record<string, unknown>

/** The text to look for, or undefined for a hint that says nothing */
export function readHint(hint: unknown): string | undefined {
  if (typeof hint !== 'string' && typeof hint !== 'number') return undefined
  return String(hint).trim() || undefined
}

/** Text that differs only in case, in space around it or in how Unicode composes it is equal */
const comparable = (text: string) => text.normalize('NFC').trim().toLowerCase().normalize('NFC')

const TEXT_TYPES = new Set(['string', 'markdown', 'url'])

const NAME_FIELDS = new Set(['name', 'title', 'label'])

/**
 * The fields to compare: those that name the record, or else every field that the schema declares as
 * one text. Lists, references and `$` fields are not.
 */
function comparedFields(entity: ParsedEntity): string[] {
  const texts = [...entity.fields.values()]
    .filter(
      (field) =>
        !field.isRelation &&
        !field.isArray &&
        !field.name.startsWith('$') &&
        (TEXT_TYPES.has(field.type) || isPromptField(field))
    )
    .map((field) => field.name)
  const names = texts.filter((name) => NAME_FIELDS.has(name))
  return names.length > 0 ? names : texts
}

/** Whether every provider finds the character, however the record has it and in whatever case */
function isPlain(char: string): boolean {
  // Unicode has a second character for ; and ` and K, and JSON escapes the other two
  if (/[ -~]/.test(char)) return !/[;`k"\\]/i.test(char)
  // Letters such as é can be stored as two characters, and SQLite ignores the case of ASCII only
  return (
    /[\p{L}\p{N}]/u.test(char) &&
    [char.normalize('NFD'), char.toLowerCase(), char.toUpperCase()].every((form) => form === char)
  )
}

/** A Durable Object refuses a longer LIKE pattern: 50 bytes, with a % at both ends */
const MAX_PATTERN_BYTES = 48

/** The longest part of `text` that finds each record with an equal text, or undefined */
function searchableText(text: string): string | undefined {
  const parts = ['']
  for (const char of text.normalize('NFC')) {
    if (isPlain(char)) parts[parts.length - 1] += char
    else parts.push('')
  }
  const [longest] = parts.map((part) => part.trim()).sort((a, b) => b.length - a.length)
  let query = ''
  let size = 0
  for (const char of longest ?? '') {
    // These two get an escape in a pattern
    size += '%_'.includes(char) ? 2 : new TextEncoder().encode(char).length
    if (size > MAX_PATTERN_BYTES) break
    query += char
  }
  return query.trim() || undefined
}

const PAGE_SIZE = 1000
/** A provider can have a limit of its own below PAGE_SIZE, but none is known to give fewer */
const SMALLEST_LIMIT = 100

async function* everyRow(read: (page: { limit: number; offset: number }) => Promise<Row[]>) {
  let first: unknown
  for (let offset = 0; ; ) {
    const page = await read({ limit: PAGE_SIZE, offset })
    const id = page[0] && (page[0]['$id'] ?? page[0]['id'])
    // A provider that ignores the offset sends the same page again
    if (offset > 0 && id === first) return
    first = id
    yield* page
    if (page.length < SMALLEST_LIMIT) return
    offset += page.length
  }
}

/**
 * The records of a type with a compared field equal to `hint`, oldest first, and by id if they are
 * of the same age or the provider does not give it.
 *
 * The provider's search only narrows down what has to be read. All of its results are, because it can
 * rank an equal text below many that contain the hint. For `Élan` it searches for `lan`. `Ελλάδα` has
 * no part that every provider finds, so all records of the type are read.
 */
export async function findExact(
  type: string,
  hint: string,
  schema: ParsedSchema,
  provider: DBProvider
): Promise<string[]> {
  const entity = schema.entities.get(type)
  const fields = entity ? comparedFields(entity) : []
  const wanted = comparable(hint)
  if (fields.length === 0 || !wanted) return []

  const query = searchableText(hint)
  const found: Array<{ id: string; createdAt: string }> = []
  const rows = provider.searchReadsAll
    ? await readType(provider, type)
    : everyRow((page) => (query ? provider.search(type, query, page) : provider.list(type, page)))
  for await (const row of rows) {
    const isEqual = fields.some((field) => {
      const value = row[field]
      return typeof value === 'string' && comparable(value) === wanted
    })
    if (!isEqual) continue
    const createdAt = row['createdAt']
    found.push({
      id: String(row['$id'] ?? row['id']),
      createdAt: createdAt instanceof Date ? createdAt.toISOString() : String(createdAt ?? ''),
    })
  }
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  found.sort((a, b) => compare(a.createdAt, b.createdAt) || compare(a.id, b.id))
  return [...new Set(found.map(({ id }) => id))]
}
