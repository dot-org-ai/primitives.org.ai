import { isAPI, isSite } from './src/types.ts'

export default [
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
