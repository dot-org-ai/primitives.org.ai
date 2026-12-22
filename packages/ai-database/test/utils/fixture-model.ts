/**
 * A deterministic stand-in for the model behind `ai-functions`.
 *
 * ```ts
 * vi.mock('ai-functions', () => import('./utils/fixture-model.js'))
 * ```
 *
 * It answers every text field with the prompt it received, so a test can check both that the
 * answer was stored and what the model was told. `FIXTURE_MARK` starts each answer. No placeholder
 * value contains it.
 */

import { expect, vi } from 'vitest'

export const FIXTURE_MARK = '[fixture model]'

export interface FixtureCall {
  model: string
  schema: Record<string, unknown>
  prompt: string
}

function answerField(name: string, hint: unknown, prompt: string): unknown {
  if (Array.isArray(hint)) return [answerField(name, hint[0], prompt)]
  if (hint === 'number') return 42
  if (hint === 'boolean') return true
  const text = String(hint)
  // 'low/medium/high' and 'draft | published' list the allowed answers
  const options = text.split(/\s*[|/]\s*/)
  if (options.length > 1 && options.every((option) => /^[\w-]+$/.test(option))) return options[0]
  return `${FIXTURE_MARK} ${name} (${text}): ${prompt}`
}

export const generateObject = vi.fn(async ({ schema, prompt }: FixtureCall) => ({
  object: Object.fromEntries(
    Object.entries(schema).map(([name, hint]) => [name, answerField(name, hint, prompt)])
  ) as Record<string, unknown>,
}))

/** The calls that asked for an entity of this type, oldest first */
export function callsFor(type: string): FixtureCall[] {
  return generateObject.mock.calls
    .map(([call]) => call)
    .filter(({ prompt }) => new RegExp(`Generate an? ${type} (entity )?with the`).test(prompt))
}

/** Assert that the model was asked for this record, and that no field was filled some other way */
export function expectGenerated(record: unknown, type: string): void {
  expect(callsFor(type).length, `model calls for ${type}`).toBeGreaterThan(0)
  expect(record).toMatchObject({ $type: type })
  expect((record as Record<string, unknown>)['$placeholderFields']).toBeUndefined()
}
