/** The answer to a prompt for named lists, whose names only the model knows */
import { parsePartialJson } from 'ai'
import { tryParseJson } from './batch/provider.js'
import type { SimpleSchema } from './schema.js'

/** A schema cannot leave the names open, so the lists come as a JSON text */
export const LISTS_SCHEMA = {
  categories: ['Category names as strings'],
  data: 'JSON string containing the categorized lists',
} satisfies SimpleSchema

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The lists in what the model gave for `LISTS_SCHEMA`. Some providers ignore a schema. */
export function listsFrom(generated: unknown): Record<string, string[]> {
  const form = tryParse(generated)
  const isInForm = isObject(form) && (typeof form['data'] === 'string' || isObject(form['data']))
  const lists = isInForm ? tryParse(form['data']) : form
  const isLists = isObject(lists) && Object.values(lists).every(Array.isArray)
  // There can be nothing to list, but then the model names no lists
  const named = isInForm ? form['categories'] : undefined
  const namesNone = Array.isArray(named) && named.length === 0
  if (isLists && (namesNone || Object.keys(lists).length > 0)) {
    return lists as Record<string, string[]>
  }
  const given = isInForm ? form['data'] : generated
  const text = String(typeof given === 'string' ? given : JSON.stringify(given))
  throw new Error(`The model gave no lists in JSON, but: ${text.slice(0, 200)}`)
}

/** The lists in a part of the answer, or nothing before the first one */
export async function partialListsFrom(partial: unknown): Promise<unknown> {
  const data = isObject(partial) ? partial['data'] : undefined
  const lists = typeof data === 'string' ? (await parsePartialJson(data)).value : data
  return isObject(lists) && Object.keys(lists).length > 0 ? lists : undefined
}

const tryParse = (value: unknown): unknown =>
  typeof value === 'string' ? tryParseJson(value, true) : value
