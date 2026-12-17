import { typeProbe } from '../digital-specs/test/type-probe.mjs'

const site = `
  import type { DefineSite } from './src/index.js'
  declare const defineSite: DefineSite
  const site = defineSite({ slug: 'store', pages: [{ path: '/', title: 'Home' }] })
`
const accesses = {
  read: 'const title: string = site.pages[0].title',
  append: "site.pages.push({ path: '/about', title: 'About' })",
  replace: 'site.pages = []',
  edit: "site.pages[0].path = '/home'",
  rename: "site.slug = 'other'",
}
const examples = Object.fromEntries(
  Object.entries(accesses).map(([key, code]) => [key, site + code])
)
const accepts = typeProbe(import.meta.url, examples, { rejectionCodes: [2339, 2540] })

export default [
  {
    id: 'readonly-site',
    given: 'a typed site with a home page',
    when: 'a consumer reads the page or tries to change the published site',
    then: 'the compiler allows reading but rejects edits to the slug, pages and route',
    domains: { operation: Object.keys(accesses) },
    model: ({ operation }) => operation === 'read',
    observe: async ({ operation }) => accepts(operation),
  },
]
