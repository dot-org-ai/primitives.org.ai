/** The names and inputs of tools, as a provider accepts them. */
import { describe, expect, it } from 'vitest'
import { toolInputForModel, toolNamesForModel } from '../src/index.js'

/** What Anthropic, OpenAI and Google all accept */
const ACCEPTED = /^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/

const modelNames = (names: string[]) => {
  const map = toolNamesForModel(names)
  return names.map(map.toModel)
}

describe('toolNamesForModel', () => {
  it.each([
    ['communication.email.send', 'communication_email_send'],
    ['get-weather_2', 'get-weather_2'],
    ['2fa.check', '_2fa_check'],
    ['-dash', '_-dash'],
    ['Ünï code', '_n__code'],
    ['', '_'],
    // As a key, it would set the prototype of the object with the tools
    ['__proto__', '___proto__'],
    ['..proto..', '___proto__'],
    ['a'.repeat(80), 'a'.repeat(64)],
  ])('gives %j the name %j', (name, expected) => {
    expect(modelNames([name])).toEqual([expected])
    expect(expected).toMatch(ACCEPTED)
    expect(toolNamesForModel([name]).toOriginal(expected)).toBe(name)
  })

  it.each([
    ['one that fits and one that changes', ['a_b', 'a.b']],
    ['several that change', ['a.b', 'a:b', 'a b', 'a/b']],
    ['long ones with the same start', ['x'.repeat(70), `${'x'.repeat(70)}y`]],
    ['one that fits at the full length', ['x'.repeat(64), 'x'.repeat(65)]],
    ['names of objects', ['__proto__', 'constructor', '..proto..', 'toString', '___proto__']],
  ])('keeps apart %s, in any order', (_what, names) => {
    const map = toolNamesForModel(names)
    const reversed = toolNamesForModel([...names].reverse())
    expect(new Set(names.map(map.toModel)).size).toBe(names.length)
    for (const name of names) {
      expect(map.toModel(name)).toMatch(ACCEPTED)
      expect(map.toOriginal(map.toModel(name))).toBe(name)
      expect(reversed.toModel(name)).toBe(map.toModel(name))
    }
  })

  it('never takes the name of a tool whose name fits', () => {
    const taken = toolNamesForModel(['a.b', 'a:b']).toModel('a.b')
    const names = [taken, 'a.b', 'a:b']
    expect(new Set(modelNames(names)).size).toBe(3)
    expect(modelNames(names)[0]).toBe(taken)
  })

  it('leaves unknown names as they are', () => {
    const map = toolNamesForModel(['a.b'])
    expect(map.toModel('c.d')).toBe('c.d')
    expect(map.toOriginal('c_d')).toBe('c_d')
  })
})

describe('toolInputForModel', () => {
  const schema = {
    type: 'object',
    properties: { to: { type: 'array', items: { type: 'string' } }, vars: { type: 'object' } },
    required: ['to'],
  }

  it('gives the model the schema as it is', () => {
    expect(toolInputForModel(schema).jsonSchema).toEqual({ ...schema, additionalProperties: false })
  })

  it('checks only that the required arguments are there, and drops unknown ones', async () => {
    const { validate } = toolInputForModel(schema)
    expect(await validate!({ to: ['a'], other: 1 })).toEqual({
      success: true,
      value: { to: ['a'] },
    })
    for (const value of [{}, { to: undefined }, null, [], 'to']) {
      expect(await validate!(value)).toMatchObject({ success: false })
    }
  })

  it.each([
    [true, true],
    [{ type: 'string' }, true],
    [{}, true],
    [false, false],
    [undefined, false],
  ])('keeps arguments without a name with additionalProperties %j: %s', async (given, keeps) => {
    const open = { ...schema, ...(given !== undefined && { additionalProperties: given }) }
    const { validate } = toolInputForModel(open as typeof schema)
    const value = { to: ['a'], other: 'b', none: undefined }
    expect(await validate!(value)).toStrictEqual({
      success: true,
      value: keeps ? { to: ['a'], other: 'b' } : { to: ['a'] },
    })
  })
})
