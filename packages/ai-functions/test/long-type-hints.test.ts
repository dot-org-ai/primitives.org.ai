import { expect, it } from 'vitest'
import { expectFast } from '../../digital-workers/test/support/speed.js'
import { convertArgsToJSONSchema } from '../src/function-registry.js'
import { schema } from '../src/schema.js'

it('reads a description with many blanks in linear time', async () => {
  const fill = (n: number) => `a${' '.repeat(n)}b`
  await expectFast('arguments', 200_000, fill, (text) => convertArgsToJSONSchema({ a: text }))
  await expectFast('schema', 200_000, fill, (text) => schema({ a: text }))
  expect(convertArgsToJSONSchema({ a: 'The age   (Number)' })).toMatchObject({
    properties: { a: { type: 'number', description: 'The age' } },
  })
})
