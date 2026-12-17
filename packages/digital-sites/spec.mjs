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

// A site publisher can compose pages from other authors without taking write access.
const fragments = {
  valid: "{ path: '/docs', title: 'Documentation' }",
  missingPath: "{ title: 'Documentation' }",
  missingTitle: "{ path: '/docs' }",
  invalidTitle: "{ path: '/docs', title: 12 }",
}
const slugs = { named: "slug: 'business',", absent: '', numeric: 'slug: 123,' }
const compositions = {}
for (const [slug, identity] of Object.entries(slugs)) {
  for (const [page, fragment] of Object.entries(fragments)) {
    compositions[slug + page] = `
      import type { DefineSite, DigitalSite } from './src/index.js'
      declare const publish: DefineSite
      const primary = [{ path: '/', title: 'Home' }] as const
      const supplied = [${fragment}] as const
      const pages = [...primary, ...supplied] as const
      const site: DigitalSite = publish({ ${identity} pages })
    `
  }
}
const publishable = typeProbe(import.meta.url, compositions)

export default [
  {
    id: 'site-composition',
    given: 'a publisher combines a home page with a separately authored page',
    when: 'the compiler checks a proposed site and its immutable page collection',
    then: 'a string slug and a string path and title for every page are required',
    domains: { slug: Object.keys(slugs), page: Object.keys(fragments) },
    model: ({ slug, page }) => slug === 'named' && page === 'valid',
    observe: async ({ slug, page }) => publishable(slug + page),
  },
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
