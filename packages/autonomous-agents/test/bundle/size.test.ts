/** Only agentAsWorker() needs the model providers. A Worker without it must not ship them. */
import { builtinModules } from 'node:module'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'
import { expect, it } from 'vitest'

const MAX_GZIPPED_KB = 20

/** The sandbox of ai-functions, which no imported file may reach */
const SANDBOX = /\.wasm$|miniflare|\/ai-evaluate\//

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
    external: ['cloudflare:*', 'node:*', ...builtinModules],
    // Wrangler uploads every .wasm that any file imports, also when the code around it is dropped
    loader: { '.wasm': 'empty' },
    logLevel: 'silent',
  })
  expect(Object.keys(metafile.inputs).filter((file) => SANDBOX.test(file))).toEqual([])
  const files = Object.keys(Object.values(metafile.outputs)[0]!.inputs)
  return { files, kilobytes: gzipSync(outputFiles[0]!.contents).length / 1024 }
}

it('a Worker with only the service stays small', async () => {
  const { files, kilobytes } = await bundle(
    `export { default, AgentServiceCore, AgentStateDO } from './worker.ts'`
  )
  expect(files.filter((file) => /ai-functions|ai-providers/.test(file))).toEqual([])
  expect(kilobytes).toBeLessThan(MAX_GZIPPED_KB)
})

it.each([
  ['all exports', `export * from './worker.ts'; export { default } from './worker.ts'`],
  [
    'Agent and agentAsWorker()',
    `export { agentAsWorker } from './worker.ts'; export { Agent } from './index.ts'`,
  ],
])('a Worker with %s has the model providers, but no sandbox', async (_name, code) => {
  const { files, kilobytes } = await bundle(code)
  expect(files.some((file) => file.includes('ai-providers/dist/'))).toBe(true)
  expect(kilobytes).toBeLessThan(500)
})
