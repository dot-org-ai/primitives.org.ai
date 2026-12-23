/** Only agentAsWorker() needs ai-functions with its model providers. A Worker without it must not ship them. */
import { builtinModules } from 'node:module'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'
import { expect, it } from 'vitest'

const MAX_GZIPPED_KB = 20

/** A Worker with these exports of ./worker, and the files of ai-functions in it */
async function bundle(names: string) {
  const { metafile, outputFiles } = await build({
    stdin: {
      contents: `export { ${names} } from './worker.ts'`,
      resolveDir: fileURLToPath(new URL('../../src', import.meta.url)),
    },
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
  const output = Object.values(metafile.outputs)[0]!
  const used = Object.keys(output.inputs).filter((input) => input.includes('ai-functions/'))
  return { used, kilobytes: gzipSync(outputFiles[0]!.contents).length / 1024 }
}

it('a Worker with only the service stays small', async () => {
  const { used, kilobytes } = await bundle('default, AgentServiceCore, AgentStateDO')
  expect(used).toEqual([])
  expect(kilobytes).toBeLessThan(MAX_GZIPPED_KB)
})

it('a Worker with agentAsWorker() has what that needs', async () => {
  const { used } = await bundle('agentAsWorker')
  expect(used.some((input) => input.endsWith('/generate.js'))).toBe(true)
})
