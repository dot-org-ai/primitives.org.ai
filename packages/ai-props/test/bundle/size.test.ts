/** The Worker needs the model providers of ai-functions, but not its sandbox and the rest */
import { builtinModules } from 'node:module'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'
import { expect, it } from 'vitest'

/** A Worker with this code: its compressed size, and the files in it */
async function bundle(contents: string) {
  const { metafile, outputFiles } = await build({
    stdin: { contents, resolveDir: fileURLToPath(new URL('../../src', import.meta.url)) },
    bundle: true,
    minify: true,
    write: false,
    metafile: true,
    format: 'esm',
    platform: 'browser',
    conditions: ['workerd', 'worker'],
    external: ['cloudflare:*', 'node:*', ...builtinModules, '*.wasm'],
    logLevel: 'silent',
  })
  const files = Object.keys(Object.values(metafile.outputs)[0]!.inputs)
  return { files, kilobytes: gzipSync(outputFiles[0]!.contents).length / 1024 }
}

it('the whole Worker has the model providers, but no sandbox', async () => {
  const { files, kilobytes } = await bundle(
    `export * from './worker.ts'; export { default } from './worker.ts'`
  )
  expect(files.filter((file) => /miniflare|ai-evaluate/.test(file))).toEqual([])
  expect(files.some((file) => file.includes('ai-providers/dist/'))).toBe(true)
  expect(kilobytes).toBeLessThan(500)
})

it('a Worker with only cascades and events has no model providers', async () => {
  const { files, kilobytes } = await bundle(
    `export { CascadeExecutor, DurableCascadeExecutor, EventBridge } from './worker.ts'`
  )
  expect(files.filter((file) => /ai-functions|ai-providers/.test(file))).toEqual([])
  expect(kilobytes).toBeLessThan(20)
})
