import { isAPI, isSite } from './src/types.ts'
import { API, Endpoint } from './src/api.ts'
import { Site, Nav } from './src/site.ts'
import { registry } from './src/registry.ts'

// Product identities are scoped by the caller. Keep the global registry unchanged after every case.
const ref = (owner, surface) => 'https://' + owner + '.example.test/' + surface
const owners = ['alpha', 'beta']
const surfaces = ['api', 'site']

function bind(owner, surface, version) {
  const details = {
    id: ref(owner, surface),
    name: 'Directory',
    description: 'Browse records',
    version,
  }
  if (surface === 'api') {
    return API({
      ...details,
      auth: { type: 'apikey', header: 'X-API-Key' },
      endpoints: [Endpoint('GET', '/records', 'Read records', { auth: true })],
    })
  }
  return Site({ ...details, navigation: [Nav('Records', '/records')] })
}

export default [
  {
    id: 'independent-product-bindings',
    given: 'two businesses each publish an API and a site with the same display name',
    when: 'one owner replaces or withdraws a single product identified by its complete URL',
    then: 'the catalog and typed lookups retain all other versions and the API keeps its access settings',
    domains: { owner: owners, surface: surfaces, operation: ['replace', 'withdraw'] },
    model({ owner, surface, operation }) {
      const snapshot = {}
      for (const key of ['alpha/api', 'alpha/site', 'beta/api', 'beta/site']) {
        const affected = key === owner + '/' + surface
        if (affected && operation === 'withdraw') continue
        snapshot[key] = {
          version: affected ? '2' : '1',
          binding: key.endsWith('/api')
            ? ['GET', '/records', true, 'X-API-Key']
            : ['Records', '/records'],
          indexed: true,
        }
      }
      return snapshot
    },
    async observe({ owner, surface, operation }) {
      const original = new Map()
      try {
        for (const business of owners)
          for (const kind of surfaces) {
            const id = ref(business, kind)
            original.set(id, registry.get(id))
            bind(business, kind, '1')
          }
        if (operation === 'withdraw') registry.remove(ref(owner, surface))
        else bind(owner, surface, '2')
        const snapshot = {}
        for (const business of owners)
          for (const kind of surfaces) {
            const product = registry.get(ref(business, kind))
            if (!product) continue
            const endpoint = product.endpoints?.[0]
            const link = product.navigation?.[0]
            snapshot[business + '/' + kind] = {
              version: product.version,
              binding:
                product.type === 'api'
                  ? [endpoint.method, endpoint.path, endpoint.auth, product.auth.header]
                  : [link.label, link.href],
              indexed: registry
                .listByType(kind)
                .some((item) => item.id === product.id && item.version === product.version),
            }
          }
        return snapshot
      } finally {
        for (const [id, product] of original) {
          if (product) registry.register(product)
          else registry.remove(id)
        }
      }
    },
  },
  {
    id: 'product-surface',
    given: 'a listing product declares a site or API on the same domain',
    when: 'the publisher checks its type and surface settings',
    then: 'only the declared surface with its own valid settings is recognized',
    domains: {
      type: ['API', 'Site', 'Product'],
      authentication: ['bearer', 'api_key', 'oauth', 'none', 'unknown', null],
      siteType: ['marketing', 'docs', 'blog', 'app', 'unknown', null],
    },
    model: ({ type, authentication, siteType }) => ({
      api: type === 'API' && authentication !== null && authentication !== 'unknown',
      site: type === 'Site' && siteType !== null && siteType !== 'unknown',
    }),
    observe: async ({ type, authentication, siteType }) => {
      const product = {
        $id: 'https://homes.example/listings',
        $type: `https://schema.org.ai/${type}`,
        name: 'Listings',
        description: 'Find homes',
        status: 'active',
        version: '1',
        baseUrl: 'https://homes.example/api',
        url: 'https://homes.example/',
        ...(authentication !== null && { authentication }),
        ...(siteType !== null && { siteType }),
      }
      return { api: isAPI(product), site: isSite(product) }
    },
  },
]
