/** Workers run a bundle, in which there are no files to read and `import.meta.url` is undefined. */
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { expect, it } from 'vitest'
import { list } from '../src/index.js'

it('lists every model from a bundle that has no access to Node.js or its own URL', async () => {
  const { outputFiles, warnings } = await build({
    entryPoints: [fileURLToPath(new URL('../src/index.ts', import.meta.url))],
    bundle: true,
    write: false,
    format: 'iife', // which has no import.meta
    globalName: 'models',
    platform: 'neutral', // which has no Node.js modules
    logLevel: 'silent',
  })
  expect(warnings).toEqual([])
  const bundled = new Function(`${outputFiles[0]!.text}; return models`)() as {
    list: typeof list
  }
  expect(list().length).toBeGreaterThan(100)
  expect(bundled.list()).toEqual(list())
})
