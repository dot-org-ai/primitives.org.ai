/** The workbooks are only in memory, so what a method replaces is gone */
import { beforeEach, describe, expect, it } from 'vitest'
import { createXlsxProvider } from '../../src/providers/spreadsheet/xlsx.js'

const provider = createXlsxProvider({})
let id: string
/** The first cell of each sheet, in the order of the sheets */
const cells = async () => {
  const { sheets } = (await provider.get(id))!
  return Promise.all(
    sheets.map(async ({ name }) => [name, (await provider.getSheet(id, name))!.data![0]?.[0]])
  )
}
beforeEach(async () => {
  ;({ id } = await provider.create('Book', { sheets: [{ name: 'Data' }, { name: 'Plan' }] }))
  await provider.writeRange(id, 'Data!A1', [['d']])
  await provider.writeRange(id, 'Plan!A1', [['p']])
})
const unchanged = [
  ['Data', 'd'],
  ['Plan', 'p'],
]

describe('renameSheet()', () => {
  it.each(['Plan', 'plan', 'PLAN'])('does not replace the sheet Plan by %s', async (name) => {
    await expect(provider.renameSheet!(id, 'Data', name)).rejects.toThrow('already exists')
    expect(await cells()).toEqual(unchanged)
  })

  it('takes the name that the sheet has, also in another case', async () => {
    expect(await provider.renameSheet!(id, 'Data', 'Data')).toBe(true)
    expect(await cells()).toEqual(unchanged)
    expect(await provider.renameSheet!(id, 'Data', 'DATA')).toBe(true)
    expect(await cells()).toEqual([['DATA', 'd'], unchanged[1]])
  })

  it('keeps the place of the sheet, which a range without a name uses', async () => {
    await provider.renameSheet!(id, 'Data', 'New')
    await provider.writeRange(id, 'A1', [['x']])
    expect(await cells()).toEqual([['New', 'x'], unchanged[1]])
  })
})

it.each([
  '',
  'a'.repeat(32),
  ...[...'[]:*?/\\'].map((character) => `a${character}b`),
  "'a",
  "a'",
  'History',
])('no sheet gets the name "%s", which Excel refuses', async (name) => {
  const refused = 'Excel does not allow'
  await expect(provider.renameSheet!(id, 'Data', name)).rejects.toThrow(refused)
  await expect(provider.addSheet(id, name)).rejects.toThrow(refused)
  await expect(provider.create('b', { sheets: [{ name }] })).rejects.toThrow(refused)
  expect(await cells()).toEqual(unchanged)
})

it('a name can have 31 characters and an apostrophe inside', async () => {
  for (const name of ['a'.repeat(31), "It's"]) {
    expect(await provider.addSheet(id, name)).toMatchObject({ name })
  }
})

it('create() and addSheet() refuse a name that is there in another case', async () => {
  await expect(provider.create('b', { sheets: [{ name: 'a' }, { name: 'A' }] })).rejects.toThrow(
    'already exists'
  )
  await expect(provider.addSheet(id, 'data')).rejects.toThrow('already exists')
  expect(await cells()).toEqual(unchanged)
})

it('two sheets never have the same number, which deleteSheet() takes', async () => {
  await provider.addSheet(id, 'Third')
  await provider.deleteSheet(id, 0)
  const { index } = await provider.addSheet(id, 'Last')
  expect(await provider.deleteSheet(id, index)).toBe(true)
  expect((await cells()).map(([name]) => name)).toEqual(['Plan', 'Third'])

  await provider.addSheet(id, 'First', { index: 1 })
  expect((await provider.getSheet(id, 1))!.name).toBe('First')
  expect((await provider.getSheet(id, 2))!.name).toBe('Plan')
  expect((await cells()).map(([name]) => name)).toEqual(['First', 'Plan', 'Third'])
})

it.each([-1, 0.5, NaN, Infinity])('addSheet() refuses the index %s', async (index) => {
  await expect(provider.addSheet(id, 'New', { index })).rejects.toThrow('index')
  expect(await cells()).toEqual(unchanged)
})

describe('a range', () => {
  const values = [
    [1, 2],
    [3, 4],
  ]

  it.each(['B2:A1', 'A2:B1', 'B1:A2', 'a1:b2', '$A$1:$B$2'])('%s is A1:B2', async (range) => {
    await provider.writeRange(id, `Data!${range}`, values)
    expect((await provider.getSheet(id, 'Data'))!.data).toEqual(values)
    expect(await provider.readRange(id, `Data!${range}`)).toEqual(values)
  })

  it.each(['!A1', "''!A1"])('%s has no name of a sheet', async (range) => {
    await expect(provider.writeRange(id, range, [['x']])).rejects.toThrow('Invalid range')
    await expect(provider.readRange(id, range)).rejects.toThrow('Invalid range')
    expect(await cells()).toEqual(unchanged)
  })

  it('has a name with a line break, but no cell ß1', async () => {
    await provider.addSheet(id, 'a\nb')
    await provider.writeRange(id, "'a\nb'!A1", [['x']])
    expect(await cells()).toEqual([...unchanged, ['a\nb', 'x']])
    // In capitals it is SS1
    await expect(provider.writeRange(id, 'Data!ß1', [['x']])).rejects.toThrow('Invalid cell')
  })

  it.each(["'it''s'!A1", "it's!A1"])("%s means the sheet it's", async (range) => {
    await provider.addSheet(id, "it's")
    await provider.writeRange(id, range, [['x']])
    expect(await cells()).toEqual([...unchanged, ["it's", 'x']])
  })
})

describe('a write', () => {
  it('stays inside a range that has an end', async () => {
    await provider.writeRange(id, 'Data!A1', [['d', 'e'], ['f']])
    for (const values of [[['x'], ['x']], [['x', 'x']]]) {
      await expect(provider.writeRange(id, 'Data!A1:A1', values)).rejects.toThrow('do not fit')
    }
    expect((await provider.getSheet(id, 'Data'))!.data).toEqual([['d', 'e'], ['f']])
  })

  it('refuses the row 0, which no read gives', async () => {
    await expect(provider.writeRange(id, 'Data!A0', [['x']])).rejects.toThrow('A0')
  })

  it('goes to the sheet whose name has a ! in it', async () => {
    await provider.addSheet(id, 'Data!A1')
    await provider.writeRange(id, "'Data!A1'!A1", [['x']])
    expect(await cells()).toEqual([...unchanged, ['Data!A1', 'x']])
  })

  it('of several ranges writes all of them or none', async () => {
    const good = { range: 'Data!A1', values: [['x']] }
    for (const range of ['Gone!A1', 'Data!nowhere', 'Data!A0', 'Data!A1:A1']) {
      const bad = { range, values: [['x', 'x']] }
      await expect(provider.batchWrite!(id, [good, bad])).rejects.toThrow()
      expect(await cells()).toEqual(unchanged)
    }
    expect(await provider.batchWrite!(id, [good])).toMatchObject({ updatedCells: 1 })
  })
})
