/** The Worker checks answers with the schemas of ai-functions, and must not ship its model providers. */
import { builtinModules } from 'node:module'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'
import { expect, it } from 'vitest'

const MAX_GZIPPED_KB = 40

it('digital-workers/worker stays small', async () => {
  const { metafile, outputFiles } = await build({
    stdin: {
      contents: `export * from './worker.ts'; export { default } from './worker.ts'`,
      resolveDir: fileURLToPath(new URL('../../src', import.meta.url)),
    },
    bundle: true,
    minify: true,
    write: false,
    metafile: true,
    format: 'esm',
    platform: 'browser',
    conditions: ['workerd', 'worker'],
    external: ['cloudflare:*', 'node:*', ...builtinModules],
    // Wrangler uploads every .wasm that any file imports, also when the code around it is dropped
    loader: { '.wasm': 'empty' },
    logLevel: 'silent',
  })
  // The sandbox of ai-functions, which no imported file may reach
  const sandbox = /\.wasm$|miniflare|\/ai-evaluate\//
  expect(Object.keys(metafile.inputs).filter((file) => sandbox.test(file))).toEqual([])
  const output = Object.values(metafile.outputs)[0]!
  const used = Object.keys(output.inputs).filter((input) => input.includes('ai-functions/'))
  // The conversion of short schemas, and the check for a Zod schema
  expect(used.map((input) => input.split('/').at(-1)).sort()).toEqual([
    'schema.js',
    'type-guards.js',
  ])
  expect(gzipSync(outputFiles[0]!.contents).length / 1024).toBeLessThan(MAX_GZIPPED_KB)
})
