/**
 * Stands in for the npm registry and esm.sh, in Node and in workerd, with the answers that both gave
 * on 2026-12-22 for a package, a missing package and a missing version. The packages are written
 * for these tests: also `lodash` and `is-number` have none of the code of the real ones.
 * test/live/packages.live.test.ts asks the real services.
 */
import { afterEach, beforeEach } from 'vitest'

interface Version {
  dependencies?: Record<string, string>
  /** The files of the npm package */
  files: Record<string, string>
  /** What esm.sh makes of it */
  bundle: string
}

const lodash = (version: string): Version => ({
  files: {
    // CommonJS like the real one, so the bundler has to convert it
    'lodash.js': `
      function chunk(list, size) {
        var chunks = []
        for (var i = 0; i < list.length; i += size) chunks.push(list.slice(i, i + size))
        return chunks
      }
      function sum(list) { return list.reduce(function (a, b) { return a + b }, 0) }
      module.exports = { chunk: chunk, sum: sum, VERSION: '${version}' }`,
  },
  bundle: `
    export const chunk = (list, size) =>
      list.length ? [list.slice(0, size), ...chunk(list.slice(size), size)] : []
    export const VERSION = '${version}'
    export default { chunk, VERSION }`,
})

const named = (version: string): Version => ({
  files: { 'index.js': `export default '${version}'` },
  bundle: `export default '${version}'`,
})

const PACKAGES: Record<
  string,
  { tags: Record<string, string>; versions: Record<string, Version> }
> = {
  lodash: {
    tags: { latest: '4.18.1' },
    versions: {
      '4.17.20': lodash('4.17.20'),
      '4.17.21': lodash('4.17.21'),
      '4.18.1': lodash('4.18.1'),
    },
  },
  'is-number': { tags: { latest: '7.0.0' }, versions: { '7.0.0': named('7.0.0') } },
  'fixture-versions': {
    tags: { latest: '1.2.0', next: '2.0.0-beta.1' },
    versions: {
      '1.0.0': named('1.0.0'),
      '1.0.5': named('1.0.5'),
      '1.2.0': named('1.2.0'),
      '2.0.0-beta.1': named('2.0.0-beta.1'),
    },
  },
  '@fixture/parent': {
    tags: { latest: '1.0.0' },
    versions: {
      '1.0.0': {
        dependencies: { 'fixture-versions': '~1.0.0' },
        files: {
          'index.js': `import child from 'fixture-versions'; export default 'parent of ' + child`,
        },
        bundle: `export default 'parent of 1.0.5'`,
      },
    },
  },
}

const REGISTRY = 'https://registry.npmjs.org'
const ESM_SH = 'https://esm.sh'

/** The address that the registry has for the files of a package */
export const tarballUrl = (name: string, version: string) =>
  `${REGISTRY}/${name}/-/${name.split('/').at(-1)}-${version}.tgz`

/** A gzipped tar archive with the files under `package/`, as npm makes them */
export async function tarball(files: Record<string, string>): Promise<ArrayBuffer> {
  const encoder = new TextEncoder()
  const blocks: Uint8Array<ArrayBuffer>[] = []
  for (const [name, content] of Object.entries(files)) {
    const data = encoder.encode(content)
    const header = new Uint8Array(512)
    const put = (offset: number, text: string) => header.set(encoder.encode(text), offset)
    put(0, `package/${name}`)
    put(100, '0000644\0')
    put(108, '0000000\0')
    put(116, '0000000\0')
    put(124, data.length.toString(8).padStart(11, '0') + '\0')
    put(136, '00000000000\0')
    put(148, '        ')
    put(156, '0')
    put(257, 'ustar\0')
    put(263, '00')
    const checksum = header.reduce((sum, byte) => sum + byte, 0)
    put(148, checksum.toString(8).padStart(6, '0') + '\0 ')
    blocks.push(header, data, new Uint8Array((512 - (data.length % 512)) % 512))
  }
  blocks.push(new Uint8Array(1024))
  return new Response(
    new Blob(blocks).stream().pipeThrough(new CompressionStream('gzip'))
  ).arrayBuffer()
}

async function registryAnswer(path: string): Promise<Response> {
  for (const [name, { tags, versions }] of Object.entries(PACKAGES)) {
    const manifest = (version: string) => ({
      name,
      version,
      main: Object.keys(versions[version]!.files)[0],
      dependencies: versions[version]!.dependencies,
      dist: { tarball: tarballUrl(name, version) },
    })
    // The registry takes the name of a scoped package as one part: @scope%2Fname
    if (path === `/${name.replace('/', '%2F')}`) {
      return Response.json({
        name,
        'dist-tags': tags,
        versions: Object.fromEntries(Object.keys(versions).map((v) => [v, manifest(v)])),
      })
    }
    for (const [version, { files }] of Object.entries(versions)) {
      if (REGISTRY + path !== tarballUrl(name, version)) continue
      return new Response(
        await tarball({ 'package.json': JSON.stringify(manifest(version)), ...files })
      )
    }
  }
  return Response.json({ error: 'Not found' }, { status: 404 })
}

function esmShAnswer(path: string): Response {
  const [, name, version] = /^\/((?:@[^/]+\/)?[^/@?]+)(?:@([^/?]+))?/.exec(path) ?? []
  const found = PACKAGES[name ?? '']
  const exact = version ?? found?.tags['latest'] ?? 'latest'
  const text = (body: string, status = 200) => new Response(body, { status })
  if (!found?.versions[exact]) return text(`version ${exact} of '${name}' not found`, 404)
  const bundle = `/${name}@${exact}/es2022/${name!.split('/').at(-1)}.bundle.mjs`
  if (path === bundle) return text(found.versions[exact].bundle)
  return text(
    `/* esm.sh - ${name}@${exact} */\nexport * from "${bundle}";\n` +
      `export { default } from "${bundle}";\n`
  )
}

/**
 * Answers `fetch()` for npm and esm.sh in each test of the file or `describe` that calls this. Every
 * other address goes to the guard of the suite.
 */
export function servePackages() {
  /** The addresses that the test asked for, in order */
  const requests: string[] = []
  const replies = new Map<string, () => Response>()
  let suiteFetch: typeof fetch

  beforeEach(() => {
    requests.length = 0
    replies.clear()
    suiteFetch = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      const answer = url.origin === REGISTRY ? registryAnswer : esmShAnswer
      if (url.origin !== REGISTRY && url.origin !== ESM_SH) return suiteFetch(input, init)
      requests.push(url.href)
      const response = replies.get(url.href)?.() ?? (await answer(url.pathname))
      const location = response.headers.get('location')
      if (!location || init?.redirect === 'manual') return response
      return globalThis.fetch(new URL(location, url), init)
    }
  })
  afterEach(() => {
    globalThis.fetch = suiteFetch
  })

  return {
    requests,
    /** Answers this address otherwise, once or until the end of the test */
    reply(url: string, response: () => Response, { once = false } = {}) {
      replies.set(url, () => {
        if (once) replies.delete(url)
        return response()
      })
    },
  }
}
