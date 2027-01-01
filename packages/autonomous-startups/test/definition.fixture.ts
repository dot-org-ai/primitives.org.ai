/** A startup whose paid operation takes two steps. Each call returns a new copy to change. */
export const vendorChecks = (): any => ({
  $context: 'https://schema.org.ai',
  $type: 'Startup',
  $id: 'https://startups.example/vendor-checks',
  format: 1,
  name: 'Vendor Checks',
  description: 'Find the registered company behind a website.',
  host: 'vendor-checks.example',
  business: { customer: 'Teams that pay new vendors', seller: 'example-studio' },
  types: {
    Website: { domain: 'string', lei: 'string', title: 'string?' },
    Company: { lei: 'string', legalName: 'string', status: 'string' },
  },
  product: {
    name: 'Vendor checks',
    version: 1,
    release: 1,
    sources: {
      Website: {
        dataset: 'https://example.com/websites',
        key: ['domain'],
        indexes: [],
        refresh: '1 day',
        credit: 'Example',
        limits: 'Only websites that name their company.',
      },
      Company: {
        dataset: 'https://example.com/companies',
        key: ['lei'],
        indexes: ['legalName', 'status'],
        refresh: '7 days',
        credit: 'Example',
        limits: 'None known.',
      },
    },
    operations: {
      'Website.get(domain)': { returns: 'Website', description: 'One website.', access: 'anyone' },
      'Company.get(lei)': { returns: 'Company', description: 'One company.', access: 'key' },
      'Company.find(legalName, status?)': {
        returns: 'Company[]',
        description: 'Companies with exactly this name.',
        access: 'key',
        limit: 10,
      },
      'Website.company(domain)': {
        returns: 'Company',
        description: 'The company behind a website.',
        access: 'key',
        steps: [
          { id: 'website', use: 'Website.get', with: { domain: 'input.domain' } },
          { id: 'company', use: 'Company.get', with: { lei: 'website.lei' } },
        ],
      },
    },
    cases: {
      'Website.get': {
        hit: { with: { domain: 'acme.example' }, expect: { lei: 'A1' } },
        miss: { with: { domain: 'none.example' } },
      },
      'Company.get': {
        hit: { with: { lei: 'A1' }, expect: { legalName: 'Acme' } },
        miss: { with: { lei: '00' } },
      },
      'Company.find': {
        hit: { with: { legalName: 'Acme' }, expect: [{ lei: 'A1' }] },
        miss: { with: { legalName: 'None' } },
      },
      'Website.company': {
        hit: { with: { domain: 'acme.example' }, expect: { legalName: 'Acme' } },
        miss: { with: { domain: 'none.example' } },
      },
    },
  },
  claim: { within: '24 hours' },
  free: { uses: 10, per: 'day' },
  offers: {
    checks: {
      revision: 1,
      terms: '100 checks each month.',
      covers: ['Website.company'],
      includes: 100,
      price: { currency: 'USD', amount: 900 },
      every: 'month',
      ceiling: { currency: 'USD', amount: 900 },
    },
  },
})
