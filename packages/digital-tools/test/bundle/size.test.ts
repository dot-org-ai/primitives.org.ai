/** Workers and clients that only need the tools must not ship the model providers of ai-functions. */
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { build } from 'esbuild'
import { expect, it } from 'vitest'

/** Most of it is Zod with its conversion to JSON Schema */
const MAX_GZIPPED_KB = 30

it.each(['worker', 'registry'])(
  'digital-tools/%s stays small and without the providers of ai-functions',
  async (name) => {
    const { metafile, outputFiles } = await build({
      entryPoints: [fileURLToPath(new URL(`../../src/${name}.ts`, import.meta.url))],
      bundle: true,
      minify: true,
      write: false,
      metafile: true,
      format: 'esm',
      platform: 'browser',
      conditions: ['workerd', 'worker'],
      external: ['cloudflare:*', 'node:*'],
      // Reported in the inputs below, also when ai-functions is not built
      plugins: [
        {
          name: 'ai-functions',
          setup: ({ onLoad, onResolve }) => {
            onResolve({ filter: /^ai-functions(\/|$)/ }, ({ path }) =>
              // Only this part of it needs nothing but Zod
              path === 'ai-functions/zod3-json-schema' ? undefined : { path, namespace: 'found' }
            )
            onLoad({ filter: /.*/, namespace: 'found' }, () => ({ contents: '', loader: 'js' }))
          },
        },
      ],
      // Wrangler uploads every .wasm that any file imports, also when the code around it is dropped
      loader: { '.wasm': 'empty' },
      logLevel: 'silent',
    })
    const inputs = Object.keys(metafile.inputs)
    expect(
      inputs.filter(
        (input) =>
          /ai-functions|ai-evaluate|miniflare|\.wasm$/.test(input) &&
          !/\/ai-functions\/dist\/(zod3-json-schema|own-field)\.js$/.test(input)
      )
    ).toEqual([])
    expect(gzipSync(outputFiles[0]!.contents).length / 1024).toBeLessThan(MAX_GZIPPED_KB)
  }
)
