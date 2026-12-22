import { describe, expect, it } from 'vitest'
import { resolveSetting, type Setting, type SettingDefault } from '../src/settings.js'
import { Entities, SettingEntity } from '../src/index.js'

const parents: Record<string, string> = {
  'vin.example': 'autos.example',
  'autos.example': 'studio',
}
const parentOf = (namespace: string) => parents[namespace]
const set = (namespace: string, value: unknown, name = 'seats'): Setting => ({
  namespace,
  name,
  value,
})
const seats = (settings: Setting[], defaults: SettingDefault[] = []) =>
  resolveSetting('seats', 'vin.example', { settings, defaults, parentOf })

describe('resolveSetting', () => {
  const studio = set('studio', 1)
  const autos = set('autos.example', 2)
  const own = set('vin.example', 3)
  const saas = { type: 'SaaS', name: 'seats', value: 4 }
  const startup = { type: 'Startup', name: 'seats', value: 5 }

  it("prefers a namespace's own value, then its nearest parent's", () => {
    expect(seats([studio, autos, own])).toEqual({ value: 3, source: 'own', from: 'vin.example' })
    expect(seats([studio, autos])).toEqual({ value: 2, source: 'inherited', from: 'autos.example' })
    expect(seats([studio])).toEqual({ value: 1, source: 'inherited', from: 'studio' })
  })

  it("puts a parent's value before a type's default, most specific type first", () => {
    expect(seats([studio], [saas, startup])).toMatchObject({ value: 1 })
    expect(seats([], [saas, startup])).toEqual({ value: 4, source: 'default', from: 'SaaS' })
  })

  it('lets a locked default beat everything', () => {
    const locked = { ...startup, value: 'none', locked: true }
    expect(seats([studio, own], [saas, locked])).toEqual({
      value: 'none',
      source: 'locked',
      from: 'Startup',
    })
  })

  it.each([false, 0, '', null])('treats %j as a value, not as unset', (value) => {
    expect(seats([autos, set('vin.example', value)])).toMatchObject({ value, source: 'own' })
  })

  it('never inherits from a child, a stranger or another Setting', () => {
    const settings = [own, set('other.example', 9), set('studio', 9, 'voice')]
    expect(resolveSetting('seats', 'autos.example', { settings, parentOf })).toBeUndefined()
  })

  it('rejects a loop of parents and a Setting set twice', () => {
    const loop = { settings: [], parentOf: (ns: string) => (ns === 'a' ? 'b' : 'a') }
    expect(() => resolveSetting('seats', 'a', loop)).toThrow(/own ancestor/)
    expect(() => seats([own, own])).toThrow(/set twice/)
  })
})

it('Setting is a registered Noun with the fields a record carries', () => {
  expect(Entities.Setting).toBe(SettingEntity)
  expect(Object.keys(SettingEntity.properties)).toEqual(
    expect.arrayContaining(Object.keys(set('a', 1)))
  )
})
