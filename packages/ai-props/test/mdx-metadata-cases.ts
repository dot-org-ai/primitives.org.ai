/**
 * Shared cases for the `metadata` export in compileMDX.
 *
 * MDX text can come from a model or a user, so compiling it must never run it. The same cases run
 * in Node and in the Workers pool, because the runtimes treat `new Function` differently.
 */

import { afterEach, describe, expect, it } from 'vitest'
import { createCacheKey } from '../src/cache.js'
import { mergeWithGenerated } from '../src/generate.js'
import { createMDXCacheKey } from '../src/mdx-utils.js'
import { compileMDX, parseMDX } from '../src/mdx.js'
import type { MDXParseError } from '../src/mdx.js'
import { sanitizeProps } from '../src/validate.js'

const MARKER = '__mdxPayloadRan'
const globals = globalThis as unknown as Record<string, unknown>
const RUN = `(globalThis.${MARKER} = true)`

async function metadataOf(literal: string): Promise<Record<string, unknown> | undefined> {
  return (await compileMDX(`export const metadata = ${literal}\n\n# Page`)).metadata
}

async function errorOf(mdx: string): Promise<MDXParseError> {
  try {
    await compileMDX(mdx)
  } catch (error) {
    return error as MDXParseError
  }
  throw new Error('expected compileMDX to reject')
}

export function defineMetadataTests(runtime: string): void {
  describe(`compileMDX metadata in ${runtime}`, () => {
    afterEach(() => {
      delete globals[MARKER]
    })

    describe('never runs MDX text', () => {
      const payloads: Record<string, string> = {
        'a value': `export const metadata = { title: ${RUN} }`,
        'an immediately invoked function': `export const metadata = { a: (() => { globalThis.${MARKER} = true })() }`,
        'a computed key': `export const metadata = { [${RUN}]: 1 }`,
        'a template substitution': `export const metadata = { a: \`\${${RUN}}\` }`,
        'a spread': `export const metadata = { ...${RUN} }`,
        'a tagged template': `export const metadata = { a: String.raw\`\${${RUN}}\` }`,
        'code after the object': `export const metadata = {}, x = ${RUN}`,
        'a constructor chain': `export const metadata = { a: [].constructor.constructor('globalThis.${MARKER} = true')() }`,
      }

      for (const [name, source] of Object.entries(payloads)) {
        it(`rejects ${name} without running it`, async () => {
          const error = await errorOf(`${source}\n\n# Page`)

          expect(globals[MARKER]).toBeUndefined()
          expect(error.message).toContain('Invalid metadata export')
          expect(error.line).toBe(1)
        })
      }

      it('ignores exports with other names', async () => {
        const compiled = await compileMDX(`export const config = { a: ${RUN} }\n\n# Page`)

        expect(globals[MARKER]).toBeUndefined()
        expect(compiled.metadata).toBeUndefined()
        expect(compiled({})).toBe('# Page')
      })

      it('never reaches the Function constructor or eval', async () => {
        const original = { Function: globalThis.Function, eval: globalThis.eval }
        const calls: string[] = []
        const trap = (name: string) =>
          function () {
            calls.push(name)
            throw new Error(`${name} was called`)
          }
        try {
          globals['Function'] = trap('Function')
          globals['eval'] = trap('eval')
          const { metadata } = await compileMDX(`export const metadata = { title: 'Safe' }\n\n# P`)
          expect(metadata).toEqual({ title: 'Safe' })
        } finally {
          Object.assign(globals, original)
        }
        expect(calls).toEqual([])
      })
    })

    describe('reads data literals', () => {
      it('reads nested objects, arrays and every scalar', async () => {
        const mdx = `export const metadata = {
  // a comment with a brace }
  title: 'Nested', /* and { another */
  'quoted-key': "double",
  template: \`two
lines\`,
  1: [1, -2.5, .5, 1e3, 0xff, 1_000,],
  flags: { yes: true, no: false, none: null, deep: { list: [{ a: 1 }, []] }, },
  braces: 'a } b { c',
};

# Page`
        const compiled = await compileMDX(mdx)

        expect(compiled.metadata).toEqual({
          title: 'Nested',
          'quoted-key': 'double',
          template: 'two\nlines',
          1: [1, -2.5, 0.5, 1000, 255, 1000],
          flags: { yes: true, no: false, none: null, deep: { list: [{ a: 1 }, []] } },
          braces: 'a } b { c',
        })
        expect(compiled({})).toBe('# Page')
      })

      it('reads string escapes', async () => {
        const literal = String.raw`{ a: 'it\'s', b: "\x41\u0042\u{1F600}\n\t\\", c: ${'`\\`\\${x} $5`'} }`

        expect(await metadataOf(literal)).toEqual({
          a: "it's",
          b: 'AB\u{1F600}\n\t\\',
          c: '`${x} $5',
        })
      })

      it('reads text with CRLF line endings', async () => {
        const compiled = await compileMDX(
          'export const metadata = {\r\n  a: `x\r\ny`,\r\n}\r\n\r\n# Page'
        )

        expect(compiled.metadata).toEqual({ a: 'x\ny' })
        expect(compiled({})).toBe('# Page')
      })

      it('reads an empty object', async () => {
        expect(await metadataOf('{}')).toEqual({})
      })

      it('finds metadata after imports and other exports', async () => {
        const compiled = await compileMDX(`import { A } from './a'
export const other = { a: 1 }
export const metadata = { seo: { title: 'Second' } }

# Page`)

        expect(compiled.metadata).toEqual({ seo: { title: 'Second' } })
        expect(compiled({})).toBe('# Page')
      })

      it('ignores metadata in frontmatter, code fences and comments', async () => {
        const compiled = await compileMDX(`---
title: Docs
---
{/*
export const metadata = { from: 'comment' }
*/}

\`\`\`js
export const metadata = { from: getTitle() }
\`\`\`

export const metadata = { from: 'page' }`)

        expect(compiled.metadata).toEqual({ from: 'page' })
      })
    })

    describe('reports what it cannot read', () => {
      const invalid: Record<string, string> = {
        'an identifier': '{ a: title }',
        undefined: '{ a: undefined }',
        'a call': '{ a: new Date() }',
        arithmetic: '{ a: 1 + 1 }',
        'string concatenation': "{ a: 'x' + 'y' }",
        'a shorthand property': '{ title }',
        'a method': '{ a() { return 1 } }',
        'a getter': '{ get a() { return 1 } }',
        'a regular expression': '{ a: /x/ }',
        'a bigint': '{ a: 1n }',
        'a legacy octal': '{ a: 010 }',
        'an array hole': '{ a: [1,,2] }',
        'a missing comma': '{ a: 1 b: 2 }',
        'an unterminated string': "{ a: 'x\n }",
        'an unterminated object': '{ a: 1',
        'an unterminated comment': '{ /* a: 1 }',
        'a non-object value': "'title'",
        'a reference': 'shared',
        'member access': '{ a: 1 }.a',
        'extreme nesting': `{ a: ${'['.repeat(100_000)} }`,
      }

      for (const [name, literal] of Object.entries(invalid)) {
        it(`rejects ${name}`, async () => {
          await expect(metadataOf(literal)).rejects.toThrow('Invalid metadata export')
        })
      }

      it('gives the position in the original text', async () => {
        const error = await errorOf(
          `---\ntitle: x\n---\n\nexport const metadata = {\n  a: 1,\n  b: nope,\n}`
        )

        expect(error.message).toContain('nope')
        expect([error.line, error.column]).toEqual([7, 6])
      })
    })

    describe('hostile input', () => {
      for (const unit of [
        '```x\n',
        '~~~a b\n',
        '{/* ',
        '<!-- ',
        "{'",
        '` ',
        'export const a = (\n\n',
        'import {\n',
        'export default a\n',
      ]) {
        it(`reads many of ${JSON.stringify(unit)} in linear time`, async () => {
          const { metadata } = await compileMDX(
            `export const metadata = { a: 1 }\n\n${unit.repeat(40_000)}`
          )
          expect(metadata).toEqual({ a: 1 })
        }, 2_000)
      }
    })

    describe('prototypes', () => {
      for (const key of ['__proto__', "'__proto__'", String.raw`"\x5f_proto__"`]) {
        it(`rejects the key ${key}`, async () => {
          await expect(metadataOf(`{ a: { ${key}: { polluted: true } } }`)).rejects.toThrow(
            '__proto__'
          )
          expect(({} as Record<string, unknown>)['polluted']).toBeUndefined()
        })
      }

      it('keeps constructor and prototype as plain own data', async () => {
        const metadata = await metadataOf('{ constructor: { prototype: { polluted: true } } }')

        expect(Object.getPrototypeOf(metadata)).toBe(Object.prototype)
        expect(Object.keys(metadata!)).toEqual(['constructor'])
        expect(({} as Record<string, unknown>)['polluted']).toBeUndefined()
      })
    })

    describe('import and export statements', () => {
      const removed: Record<string, string> = {
        'a named import over several lines': "import {\n  A,\n  B as C,\n} from './a'",
        'every import form': [
          "import './a.css'",
          "import A from './a'",
          "import * as ns from './a';",
          "import A, { type B } from './a' // why",
          "import type { C } from './c'",
          "import data from './d.json' with { type: 'json' }",
        ].join('\n'),
        'an object over several lines':
          "export const config = {\n  a: '}',\n\n  // it's a brace }\n  b: `${[1].map((x) => `{${x}`)}`,\n}",
        'a function with blank lines':
          "export function Card({ title }) {\n  const x = /[}/]/\n\n  return <p>Don't {title}</p>\n}",
        'an async function and a class':
          'export async function load() {\n  return 1\n}\nexport class A extends B {\n  b = 1\n}',
        'an arrow function': 'export const Card = ({ a }) => (\n  <p>\n    {a}\n  </p>\n)',
        'an arrow function without parentheses': "export const Card = () => <div>\n  Don't\n</div>",
        'a chain and an operator':
          'export const a = [1]\n  .map((x) => x)\n  .join()\nexport const b =\n  1 +\n  2;',
        'every other export form': [
          "export * from './a'",
          "export * as ns from './a'",
          "export {\n  a,\n  b as c,\n} from './b'",
          'export { d }',
          'export default Layout',
          'export default ({ children }) => {\n  return children\n}',
          'export let e, f = 2',
        ].join('\n'),
      }
      for (const [name, source] of Object.entries(removed)) {
        it(`removes ${name}`, async () => {
          expect((await compileMDX(`${source}\n\n# Page\n\nText`))({})).toBe('# Page\n\nText')
          expect((await compileMDX(`# Page\n\n${source}\n\nText`))({})).toMatch(/^# Page\n+Text$/)
        })
      }

      const kept: Record<string, string> = {
        'prose that starts with import': 'import duties rise from May, says the "Times".',
        'prose that starts with export': 'export markets grew.\nexport default settings to a file.',
        'prose that names a keyword':
          'export const values to disk.\n\nexport function keys work.\n\nexport class sizes vary.',
        'a wrapped line in a paragraph':
          "To load it, write\nimport { a } from 'a'\nand to share it, write\nexport default a",
        'a fenced sample':
          "```js\nimport a from 'a'\n\nexport const b = {\n  c: 1,\n}\n```\n\n~~~\nexport default a\n~~~",
        'a list item': "- import a from 'a'\n- export default a",
      }
      for (const [name, source] of Object.entries(kept)) {
        it(`keeps ${name}`, async () => {
          expect((await compileMDX(source))({})).toBe(source)
          const mixed = `import x from 'x'\n\n${source}\n\nexport const y = {\n  z: 1,\n}`
          expect((await compileMDX(mixed))({})).toBe(source)
        })
      }

      it('does not read components inside a statement', async () => {
        const compiled = await compileMDX(
          'export const Card = () => {\n  return <Inner a="1" />\n}\n\n<Card />',
          { components: { Card: () => 'card', Inner: () => 'inner' } }
        )
        expect(compiled({})).toBe('card')
      })

      it('removes an unfinished statement up to the next blank line', async () => {
        expect((await compileMDX('export const a = {\n  b: 1,\n\n# Page'))({})).toBe('# Page')
      })
    })

    describe('prototypes in other parsed text', () => {
      const frontmatter = {
        'at the top': '__proto__:\n  admin: true',
        'in a nested object': 'a:\n  b:\n    __proto__:\n      admin: true',
        'as an array': '__proto__:\n  - 1',
        'as a scalar': '__proto__: 1',
      }
      for (const [name, yaml] of Object.entries(frontmatter)) {
        it(`rejects __proto__ in frontmatter ${name}`, () => {
          expect(() => parseMDX(`---\n${yaml}\n---\n\n# Page`)).toThrow('__proto__')
        })
      }

      for (const attribute of ['__proto__={[1]}', '__proto__="x"', 'a="1" __proto__={null}']) {
        it(`rejects the attribute ${attribute}`, () => {
          expect(() => parseMDX(`<Card ${attribute} />`)).toThrow('__proto__')
        })
      }

      it('keeps constructor and prototype as plain own data', () => {
        const { frontmatter, componentProps } = parseMDX(
          '---\nconstructor:\n  prototype:\n    admin: true\n---\n\n<Card prototype="p" constructor />'
        )

        expect(Object.getPrototypeOf(frontmatter)).toBe(Object.prototype)
        expect(Object.entries(frontmatter)).toEqual([
          ['constructor', { prototype: { admin: true } }],
        ])
        expect(Object.entries(componentProps['Card']!)).toEqual([
          ['prototype', 'p'],
          ['constructor', true],
        ])
        expect(({} as Record<string, unknown>)['admin']).toBeUndefined()
      })

      it('rejects a schema and props parsed from JSON', async () => {
        const schema = JSON.parse('{ "__proto__": "A name" }')

        expect(() => sanitizeProps(JSON.parse('{ "__proto__": { "a": 1 } }'), schema)).toThrow(
          '__proto__'
        )
        await expect(mergeWithGenerated(schema, {})).rejects.toThrow('__proto__')
      })

      it('gives contexts that differ only in __proto__ different cache keys', () => {
        const one = JSON.parse('{ "a": { "__proto__": { "b": 1 } } }')
        const two = JSON.parse('{ "a": { "__proto__": { "b": 2 } } }')

        expect(createCacheKey('x', one)).not.toBe(createCacheKey('x', two))
        expect(createMDXCacheKey('X', {}, one)).not.toBe(createMDXCacheKey('X', {}, two))
      })
    })

    describe('the check for throwing expressions', () => {
      const rejected = [
        '<>{(() => { throw new Error("x") })()}</>',
        '{(() => { throw Error("x") })()}',
        '<Card run={() => { throw new Error("x") }} />',
      ]
      for (const mdx of rejected) {
        it(`rejects ${mdx}`, async () => {
          await expect(compileMDX(`# Page\n\n${mdx}`)).rejects.toThrow('Runtime error')
        })
      }

      const accepted = [
        'Never throw new Error in a loop, and never throw Error either.',
        'Use `{ throw new Error("x") }` with care.',
        '```js\nfunction f() { throw new Error("x") }\n```',
        '<Card title="throw new Error" />',
        '{"throw new Error"}',
        '{value /* or throw new Error */}',
        'An open { brace, then throw new Error in prose.',
      ]
      for (const mdx of accepted) {
        it(`accepts ${JSON.stringify(mdx)}`, async () => {
          expect((await compileMDX(mdx))({})).toContain('throw new Error')
        })
      }

      it('accepts the text in metadata and frontmatter', async () => {
        const { metadata } = await compileMDX(
          `---\nsummary: when to {throw new Error}\n---\n\nexport const metadata = { a: 'throw new Error' }`
        )
        expect(metadata).toEqual({ a: 'throw new Error' })
      })
    })
  })
}
