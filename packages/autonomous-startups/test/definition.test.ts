import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { stringify } from 'yaml'
import {
  checkChange,
  checkDefinition,
  digest,
  parseDefinition,
  takenAway,
} from '../src/definition.js'
import { vendorChecks } from './definition.fixture.js'

const file = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url))
const example = readFileSync(file('examples/legal-entities.yaml'), 'utf8')

type Change = (draft: any) => unknown
const edited = (change: Change, draft = vendorChecks()) => {
  change(draft)
  return draft
}
const names = (problems: readonly { code: string; path: string }[]) =>
  problems.map(({ code, path }) => `${code} ${path}`)

const PAID = 'Website.company(domain)'
const op = (label: string, rest = '') => `product.operations["${label}"]${rest}`

const examples = readdirSync(file('examples')).filter((name) => name.endsWith('.yaml'))

it.each(examples)('accepts the example %s', (name) => {
  expect(parseDefinition(readFileSync(file(`examples/${name}`), 'utf8')).problems).toEqual([])
})

it('accepts a startup with steps, and one that gives and sells nothing', () => {
  expect(examples.length).toBeGreaterThan(2)
  expect(parseDefinition(example).definition?.name).toBe('Legal Entities')
  expect(checkDefinition(vendorChecks())).toEqual([])
  const small = edited((d) => {
    delete d.free
    d.offers = {}
    for (const operation of Object.values<any>(d.product.operations)) operation.access = 'anyone'
  })
  expect(checkDefinition(small)).toEqual([])
})

/** Gives every case values that are right for a text and for a date. */
const dated = (d: any) => {
  const text = JSON.stringify(d.product.cases)
  d.product.cases = JSON.parse(text.replace(/acme\.example|none\.example|Acme|None/g, '2026-01-31'))
}

describe('checkDefinition refuses', () => {
  const refused: [string, Change, ...string[]][] = [
    [
      'a result declared nowhere',
      (d) => (d.product.operations[PAID].returns = 'Firm'),
      `undeclared-type ${op(PAID, '.returns')}`,
    ],
    [
      'steps out of order',
      (d) => d.product.operations[PAID].steps.reverse(),
      `step-order ${op(PAID, '.steps[0].with.lei')}`,
      `wrong-result ${op(PAID, '.returns')}`,
    ],
    [
      'an offer that covers a missing operation',
      (d) => {
        delete d.product.operations[PAID]
        delete d.product.cases['Website.company']
      },
      'unknown-operation offers.checks.covers[0]',
    ],
    [
      'an offer that covers an operation for anyone',
      (d) => d.offers.checks.covers.push('Website.get'),
      'covers-anyone offers.checks.covers[1]',
    ],
    [
      'an offer without a ceiling',
      (d) => delete d.offers.checks.ceiling,
      'missing-field offers.checks.ceiling',
    ],
    [
      'a ceiling below the price',
      (d) => (d.offers.checks.ceiling.amount = 899),
      'ceiling-below-price offers.checks.ceiling.amount',
    ],
    [
      'a ceiling in another currency',
      (d) => (d.offers.checks.ceiling.currency = 'EUR'),
      'ceiling-currency offers.checks.ceiling.currency',
    ],
    ['another format', (d) => (d.format = 2), 'wrong-value format'],
    ['another type', (d) => (d.$type = 'Company'), 'wrong-value $type'],
    ['a missing part', (d) => delete d.claim, 'missing-field claim'],
    [
      'a version above 1,000,000',
      (d) => (d.product.version = 1_000_001),
      'wrong-type product.version',
    ],
    [
      'a release above 1,000,000',
      (d) => (d.product.release = 1_000_001),
      'wrong-type product.release',
    ],
    [
      'a revision above 1,000,000',
      (d) => (d.offers.checks.revision = 1_000_001),
      'wrong-type offers.checks.revision',
    ],
    ['a claim of 31 days', (d) => (d.claim.within = '31 days'), 'too-long claim.within'],
    ['a claim of 721 hours', (d) => (d.claim.within = '721 hours'), 'too-long claim.within'],
    ['a vague claim', (d) => (d.claim.within = 'a day'), 'wrong-value claim.within'],
    ['free without uses', (d) => (d.free.uses = 0), 'wrong-type free.uses'],
    ['another period', (d) => (d.free.per = 'week'), 'wrong-value free.per'],
    ['an $id that is no address', (d) => (d.$id = 'vendor-checks'), 'wrong-value $id'],
    ['a host with a path', (d) => (d.host = 'https://a.example/b'), 'wrong-value host'],
    ['a seller with spaces', (d) => (d.business.seller = 'My Co'), 'wrong-value business.seller'],
    [
      'a list, which is reserved',
      (d) => (d.types.Website.title = 'string[]'),
      'reserved-type types.Website.title',
    ],
    [
      'an operation that nobody can call',
      (d) => delete d.free,
      `unreachable ${op('Company.get(lei)')}`,
      `unreachable ${op('Company.find(legalName, status?)')}`,
    ],
    [
      'offers in two currencies',
      (d) => {
        const euros = { currency: 'EUR', amount: 900 }
        d.offers.more = { ...d.offers.checks, price: euros, ceiling: euros }
      },
      'mixed-currency offers.more.price.currency',
    ],
    [
      'two types that differ only in capitals',
      (d) => (d.types.WebSite = { domain: 'string' }),
      'similar-name types.WebSite',
    ],
    ['a long $id', (d) => (d.$id = 'https://a.example/' + 'a'.repeat(239)), 'too-long $id'],
    ...['a?b', 'a#b', 'a@b', 'a\\b', '?', '#'].map((end): [string, Change, string] => [
      `an $id that ends in ${end}`,
      (d) => (d.$id = 'https://a.example/' + end),
      'wrong-value $id',
    ]),
    [
      'a long name of an offer',
      (d) => (d.offers['a'.repeat(65)] = d.offers.checks),
      `wrong-name offers.${'a'.repeat(65)}`,
    ],
    ['a short description', (d) => (d.description = 'Finds a company.'), 'too-short description'],
    ['a hidden character', (d) => (d.name = 'Vendor\u202eskcehC'), 'hidden-character name'],
    ...['help', 'http://a.example', 'a@b', 'a b@c.example', 'mailto:a@b.example'].map(
      (support): [string, Change, string] => [
        `support at ${support}`,
        (d) => (d.business.support = support),
        'wrong-value business.support',
      ]
    ),
    ['empty refunds', (d) => (d.business.refunds = ''), 'wrong-type business.refunds'],
    [
      'a name that every object has',
      (d) => (d.offers.constructor = d.offers.checks),
      'wrong-name offers.constructor',
    ],
  ]
  it.each(refused)('%s', (_name, change, ...problems) => {
    expect(names(checkDefinition(edited(change)))).toEqual(problems)
  })

  it.each([
    ...['string!', 'string#', 'string = "a"', 'text', 'bool', 'email', 'decimal(10,2)', 'json'],
    ...['list<string>', 'map<string, int>', '->Website', 'Website', 'Website.domain', 'string []'],
    ...['String', 'string??', ' string', 'string ', 'int[]', 'datetime!'],
  ])('a field of type %s', (type) => {
    const draft = edited((d) => (d.types.Company.status = type))
    expect(new Set(checkDefinition(draft).map(({ path }) => path))).toEqual(
      new Set(['types.Company.status'])
    )
  })

  it('no field of the seven types', () => {
    const fields = ['string', 'int', 'number', 'boolean', 'date', 'datetime', 'url']
    const result = Object.fromEntries(
      fields.flatMap((type) => [
        [type, type],
        [`${type}Or`, type + '?'],
      ])
    )
    const draft = edited((d) => (d.types.Result = result))
    expect(checkDefinition(draft)).toEqual([])
  })

  it('no support address or refund sentence', () => {
    for (const support of ['help@vendor-checks.example', 'https://vendor-checks.example/help']) {
      const draft = edited((d) =>
        Object.assign(d.business, { support, refunds: 'Within 14 days.' })
      )
      expect(checkDefinition(draft)).toEqual([])
    }
  })

  it('an unknown field in every mapping', () => {
    // Every mapping of the format, except those whose keys the author chooses
    const free = /^(types|product\.(sources|operations|cases)|offers)$|\.with$/
    const places: string[] = []
    const visit = (value: any, path: string, add: (place: any) => void) => {
      if (value === null || typeof value !== 'object') return
      if (!Array.isArray(value) && !free.test(path)) add({ value, path })
      for (const [key, child] of Object.entries(value)) {
        visit(child, path ? `${path}.${key}` : key, add)
      }
    }
    visit(vendorChecks(), '', ({ path }) => places.push(path))
    expect(places.length).toBeGreaterThan(30)
    for (const place of places) {
      const draft = vendorChecks()
      visit(draft, '', ({ value, path }) => {
        if (path === place) value.$extra = 1
      })
      expect(checkDefinition(draft), place).toHaveLength(1)
    }
  })

  it('every problem at once', () => {
    const draft = edited((d) => {
      d.name = ''
      d.free.uses = NaN
      d.types.Company.status = 'sting'
      d.offers.checks.every = 'once'
    })
    expect(names(checkDefinition(draft))).toEqual([
      'not-data free.uses',
      'wrong-type name',
      'wrong-field-type types.Company.status',
      'missing-field offers.checks.expires',
    ])
  })

  it('any value in any place, without throwing', () => {
    const cycle: any = {}
    cycle.self = cycle
    const nothing = {}
    const values = [null, undefined, NaN, -1, 1.5, [], nothing, [null], () => 1, cycle, new Date()]
    for (const value of values) {
      expect(checkDefinition(value)).not.toEqual([])
      for (const key of Object.keys(vendorChecks())) {
        const draft = { ...vendorChecks(), [key]: value }
        // A startup may sell nothing
        const empty = key === 'offers' && value === nothing
        expect(checkDefinition(draft).length > 0, key).toBe(!empty)
      }
      for (const key of Object.keys(vendorChecks().offers.checks)) {
        const draft = edited((d) => (d.offers.checks[key] = value))
        expect(checkDefinition(draft), key).not.toEqual([])
      }
    }
  })
})

describe('checkChange', () => {
  const next = (change: Change) =>
    edited((d) => {
      d.product.release = 2
      change(d)
    })
  const found = (draft: unknown, previous: unknown = vendorChecks()) =>
    names(checkChange(previous, draft))
  const needsRevision = ['revision-needed offers.checks.revision']
  const needsVersion = (path: string) => [`version-needed ${path}`]

  it('accepts no change, and a change with a higher release', () => {
    expect(found(vendorChecks())).toEqual([])
    expect(found(next((d) => (d.name = 'Vendors')))).toEqual([])
    expect(found(next((d) => (d.product.release = 9)))).toEqual([])
  })

  it('refuses any change without a higher release', () => {
    expect(found(edited((d) => (d.host = 'new.example')))).toEqual([
      'release-needed product.release',
    ])
    const previous = next(() => {})
    expect(found(vendorChecks(), previous)).toEqual(['release-needed product.release'])
  })

  it('refuses another $id', () => {
    const draft = next((d) => (d.$id = 'https://startups.example/vendors'))
    expect(found(draft)).toEqual(['id-changed $id'])
  })

  const promises: [string, Change][] = [
    [
      'price',
      (d) => (d.offers.checks.ceiling = d.offers.checks.price = { currency: 'USD', amount: 1000 }),
    ],
    ['terms', (d) => (d.offers.checks.terms = '100 checks.')],
    ['included amount', (d) => (d.offers.checks.includes = 90)],
    ['covered operations', (d) => d.offers.checks.covers.push('Company.get')],
    [
      'steps of a covered operation',
      (d) => {
        // The result has the same type, but nobody looks at the website any more
        d.product.operations[PAID].steps.shift()
        d.product.operations[PAID].steps[0].with.lei = 'input.domain'
      },
    ],
    [
      'source behind a step',
      (d) => (d.product.sources.Company.dataset = 'https://example.com/other'),
    ],
    ['limits of a source', (d) => (d.product.sources.Website.limits = 'Only some.')],
    ['refresh of a source', (d) => (d.product.sources.Website.refresh = '30 days')],
  ]
  it.each(promises)('needs a higher revision for a change of the %s', (_name, change) => {
    expect(found(next(change))).toEqual(needsRevision)
    const revised = (revision: number) =>
      next((d) => {
        change(d)
        d.offers.checks.revision = revision
      })
    expect(found(revised(2))).toEqual([])
    expect(found(revised(3))).toEqual([])
    const second = edited((d) => (d.offers.checks.revision = 2))
    expect(found(next(change), second)).toEqual(['revision-down offers.checks.revision'])
  })

  const sellsFind: Change = (d) => (d.offers.checks.covers = ['Company.find'])
  it('counts no index that no operation uses, and no credit', () => {
    const wider = (d: any) => {
      sellsFind(d)
      d.types.Company.city = 'string'
      d.product.sources.Company.indexes.push('city')
      d.product.sources.Company.credit = 'Someone else'
    }
    expect(found(next(wider), edited(sellsFind))).toEqual([])
    const narrower = next((d) => {
      wider(d)
      d.product.sources.Company.indexes.pop()
    })
    expect(found(narrower, edited(wider))).toEqual([])
  })

  it('compares durations by their length', () => {
    const refresh = (text: string) => next((d) => (d.product.sources.Company.refresh = text))
    expect(found(refresh('168 hours'))).toEqual([])
    expect(found(refresh('169 hours'))).toEqual(needsRevision)
  })

  it('counts another seller for every offer', () => {
    const two = (d: any) => (d.offers.more = { ...d.offers.checks, covers: ['Company.get'] })
    const draft = next((d) => {
      two(d)
      d.business.seller = 'another-studio'
    })
    expect(found(draft, edited(two))).toEqual([
      ...needsRevision,
      'revision-needed offers.more.revision',
    ])
  })

  it('counts a changed, new or removed refund for every offer, but no support address', () => {
    const refunds = (text?: string) => (d: any) => {
      d.offers.more = { ...d.offers.checks, covers: ['Company.get'] }
      if (text) d.business.refunds = text
    }
    const [none, short, long] = [refunds(), refunds('Within 7 days.'), refunds('Within 14 days.')]
    for (const [was, is] of [
      [none, short],
      [short, long],
      [long, none],
    ] as const) {
      expect(found(next(is), edited(was))).toEqual([
        ...needsRevision,
        'revision-needed offers.more.revision',
      ])
    }
    expect(found(next(short), edited(short))).toEqual([])
    expect(found(next((d) => (d.business.support = 'help@a.example')))).toEqual([])
  })

  it('counts another type of a result field and of an input', () => {
    const retype = (type: string, name: string) => (d: any) => {
      d.product.version = 2
      d.types[type][name] = 'date'
    }
    expect(found(next(retype('Company', 'status')))).toEqual(needsRevision)
    // The input of Website.company is a field of Website, while its result is a Company
    const code = (d: any) => {
      dated(d)
      const digest = 'sha256:' + 'a'.repeat(64)
      d.product.sources.Website = { code: './a.mjs', digest, key: ['domain'] }
      d.product.operations[PAID] = {
        returns: 'Company',
        description: 'One.',
        access: 'key',
      }
    }
    const draft = next((d) => {
      code(d)
      retype('Website', 'domain')(d)
    })
    expect(found(draft, edited(code))).toEqual(needsRevision)
  })

  it('counts a change of the code', () => {
    const coded = (digit: string) => (d: any) => {
      const { key } = d.product.sources.Website
      d.product.sources.Website = { code: './a.mjs', digest: 'sha256:' + digit.repeat(64), key }
    }
    expect(found(next(coded('b')), edited(coded('a')))).toEqual(needsRevision)
    expect(found(next(coded('a')), edited(coded('a')))).toEqual([])
  })

  it('stops the sale of the only offer with a new release alone', () => {
    const { free: _, ...first }: any = parseDefinition(example).definition!
    const ended = (release: number) =>
      edited((d) => {
        d.product.release = release
        d.offers.lookups.ended = true
      }, structuredClone(first))
    expect(checkDefinition(ended(2))).toEqual([])
    expect(found(ended(2), first)).toEqual([])
    expect(found(ended(1), first)).toEqual(['release-needed product.release'])
    expect(found({ ...first, product: { ...first.product, release: 3 } }, ended(2))).toEqual([])
    // Its buyers still count
    const without = edited((d) => {
      const label = Object.keys(d.product.operations).find((name) => name.includes('.find('))!
      delete d.product.operations[label]
      delete d.product.cases['LegalEntityRecord.find']
      d.offers.lookups.covers.pop()
    }, ended(3))
    expect(takenAway(ended(2), without)).toMatchObject([{ operation: 'LegalEntityRecord.find' }])
  })

  it('takes a version, a release and a revision of 1,000,000', () => {
    const highest = edited((d) => {
      d.product.version = 1_000_000
      d.product.release = 1_000_000
      d.offers.checks.revision = 1_000_000
    })
    expect(checkDefinition(highest)).toEqual([])
  })

  it.each(['30 days', '720 hours', '43200 minutes'])('takes a claim of %s', (within) => {
    expect(checkDefinition(edited((d) => (d.claim.within = within)))).toEqual([])
  })

  it('starts a new offer at any revision, and lets an offer go', () => {
    const renamed = (revision: number) =>
      next((d) => (d.offers = { more: { ...d.offers.checks, revision } }))
    expect(found(renamed(1))).toEqual([])
    expect(found(renamed(2))).toEqual([])
  })

  it('accepts the revisions that a rollback leaves, against each earlier release', () => {
    const release = (number: number, change: Change) =>
      edited((d) => {
        d.product.release = number
        d.offers = { a: d.offers.checks, b: structuredClone(d.offers.checks) }
        change(d.offers)
      })
    const dearer = (offer: any, by: number, revision: number) => {
      offer.price.amount += by
      offer.ceiling.amount += by
      offer.revision = revision
    }
    const first = release(1, () => {})
    const second = release(2, (offers) => {
      dearer(offers.a, 100, 2)
      delete offers.b
    })
    const third = (a: number, b: number) =>
      release(3, (offers) => {
        dearer(offers.a, 200, a)
        dearer(offers.b, 200, b)
      })
    expect(found(second, first)).toEqual([])
    expect(found(third(3, 2), first)).toEqual([])
    expect(found(third(3, 2), second)).toEqual([])
    expect(found(third(2, 2), second)).toEqual(['revision-needed offers.a.revision'])
    expect(found(third(1, 2), second)).toEqual(['revision-down offers.a.revision'])
  })

  it('does not count a change of an operation that is not covered', () => {
    expect(
      found(next((d) => (d.product.operations['Company.find(legalName, status?)'].limit = 5)))
    ).toEqual([])
  })

  const FIND = 'Company.find(legalName, status?)'
  const rename = (d: any, to: string) => {
    d.product.operations[to] = d.product.operations[FIND]
    delete d.product.operations[FIND]
  }
  const breaking: [string, Change, string][] = [
    [
      'removed operation',
      (d) => {
        delete d.product.operations[FIND]
        delete d.product.cases['Company.find']
      },
      op(FIND),
    ],
    [
      'input that becomes required',
      (d) => {
        rename(d, 'Company.find(legalName, status)')
        for (const scene of ['hit', 'miss'])
          d.product.cases['Company.find'][scene].with.status = 'a'
      },
      op('Company.find(legalName, status)'),
    ],
    ['removed input', (d) => rename(d, 'Company.find(legalName)'), op('Company.find(legalName)')],
    ['removed field', (d) => delete d.types.Website.title, 'types.Website.title'],
    ['changed field', (d) => (d.types.Website.title = 'string'), 'types.Website.title'],
    ['tighter access', (d) => (d.product.operations[FIND].access = 'account'), op(FIND, '.access')],
  ]
  it.each(breaking)('needs a higher version for a %s', (_name, change, path) => {
    // The paid operation reads a website, so a change of that type needs a revision as well
    const revision = path.startsWith('types') ? needsRevision : []
    expect(found(next(change))).toEqual([...needsVersion(path), ...revision])
    const raised = next((d) => {
      change(d)
      d.product.version = 2
      d.offers.checks.revision = 2
    })
    expect(found(raised)).toEqual([])
  })

  it('refuses a version that goes down', () => {
    const second = edited((d) => (d.product.version = 2))
    expect(
      found(
        next(() => {}),
        second
      )
    ).toEqual(['version-down product.version'])
  })

  it('checks both definitions first', () => {
    const broken = edited((d) => (d.name = ''))
    expect(found(broken, broken)).toEqual(['wrong-type previous.name', 'wrong-type name'])
    expect(names(checkChange(undefined, vendorChecks()))).toEqual(['not-data previous'])
  })
})

describe('takenAway', () => {
  const FIND = 'Company.find(legalName, status?)'
  const before = edited((d) => {
    dated(d)
    d.offers.checks.covers = ['Company.find', 'Website.company']
  })
  const after = (change: Change) => edited(change, structuredClone(before))
  const rename = (to: string) => (d: any) => {
    d.product.operations[to] = d.product.operations[FIND]
    delete d.product.operations[FIND]
    if (to.endsWith('status)')) {
      for (const scene of ['hit', 'miss']) d.product.cases['Company.find'][scene].with.status = 'a'
    }
  }
  const remove = (d: any) => {
    delete d.product.operations[FIND]
    delete d.product.cases['Company.find']
    d.offers.checks.covers.shift()
  }

  const lost: [string, Change, string[], string[]?][] = [
    ['a removed operation', remove, ['The operation is removed.']],
    [
      'a removed field',
      (d) => {
        delete d.types.Company.status
        d.product.sources.Company.indexes.pop()
        rename('Company.find(legalName)')(d)
      },
      ['"status" is no longer returned.', 'The input "status" is no longer taken.'],
      ['"status" is no longer returned.'],
    ],
    [
      'a field of another type',
      (d) => (d.types.Company.legalName = 'date'),
      [
        '"legalName" changes from string to date.',
        'The input "legalName" changes from string to date.',
      ],
      ['"legalName" changes from string to date.'],
    ],
    [
      'a field that becomes optional',
      (d) => (d.types.Company.status = 'string?'),
      ['"status" can be absent.'],
      ['"status" can be absent.'],
    ],
    [
      'an input that becomes required',
      rename('Company.find(legalName, status)'),
      ['The input "status" is required.'],
    ],
    [
      'a removed input',
      rename('Company.find(legalName)'),
      ['The input "status" is no longer taken.'],
    ],
    [
      'stricter access',
      (d) => (d.product.operations[FIND].access = 'account'),
      ['The access changes from key to account.'],
    ],
    [
      'a lower limit',
      (d) => (d.product.operations[FIND].limit = 9),
      ['The limit falls from 10 to 9.'],
    ],
  ]
  it.each(lost)('names %s', (_name, change, find, company) => {
    expect(takenAway(before, after(change))).toEqual([
      { operation: 'Company.find', reasons: find },
      ...(company ? [{ operation: 'Website.company', reasons: company }] : []),
    ])
  })

  const kept: [string, Change][] = [
    ['source', (d) => (d.product.sources.Company.dataset = 'https://example.com/other')],
    [
      'refresh, limits and credit',
      (d) => {
        Object.assign(d.product.sources.Company, {
          refresh: '9 days',
          limits: 'Some.',
          credit: 'Us',
        })
      },
    ],
    [
      'code',
      (d) => {
        const digest = 'sha256:' + 'a'.repeat(64)
        d.product.sources.Company = { code: './a.mjs', digest, key: ['lei'] }
      },
    ],
    [
      'steps',
      (d) => {
        d.product.operations[PAID].steps.shift()
        d.product.operations[PAID].steps[0].with.lei = 'input.domain'
      },
    ],
    [
      'higher limit, looser access and new optional input',
      (d) => {
        d.product.operations[FIND].limit = 50
        d.product.operations[FIND].access = 'anyone'
        d.offers.checks.covers.shift()
        d.product.sources.Company.indexes.push('lei')
        rename('Company.find(legalName, status?, lei?)')(d)
      },
    ],
    ['new field', (d) => (d.types.Company.city = 'string?')],
    ['field that is always present', (d) => (d.types.Website.title = 'string')],
    [
      'price, seller and offer',
      (d) => {
        d.business.seller = 'another'
        delete d.offers.checks
      },
    ],
    ['operation that is not covered', (d) => delete d.types.Website.title],
  ]
  it.each(kept)('leaves out a changed %s', (_name, change) => {
    expect(takenAway(before, after(change))).toEqual([])
  })

  it('looks at the operations of live purchases, if the host names them', () => {
    const unsold = after((d) => (d.offers = {}))
    const gone = edited(
      remove,
      edited((d) => d.offers.checks.covers.unshift('Company.find'))
    )
    expect(takenAway(unsold, gone)).toEqual([])
    expect(takenAway(unsold, gone, ['Company.find'])).toHaveLength(1)
  })

  it('needs the release that was bought, after a rollback', () => {
    // Release 1 sells an operation, 2 drops it, 1 is current again, and 3 does not have it
    const second = after(remove)
    const third = edited((d) => (d.name = 'Vendors'), structuredClone(second))
    const live = before.offers.checks.covers
    expect(takenAway(second, third, live)).toEqual([])
    expect(takenAway(before, third, live)).toMatchObject([{ operation: 'Company.find' }])
  })

  it('throws for a definition that is not valid, so that no loss stays hidden', () => {
    expect(() =>
      takenAway(
        before,
        edited((d) => (d.name = ''))
      )
    ).toThrow('name: Write some text')
  })
})

describe('parseDefinition refuses', () => {
  const refused: [string, string][] = [
    ['a repeated key', example + 'name: Other\n'],
    ['a repeated key in one line', example.replace('{ lei: HW', '{ lei: a, lei: HW')],
    ['an anchor', example.replace('name: Legal', 'name: &a Legal')],
    ['an alias', example.replace('uses: 100', 'uses: &n 100').replace('format: 1', 'format: *n')],
    ['a tag', example.replace('name: Legal', 'name: !!str Legal')],
    ['another tag', example.replace('name: Legal', 'name: !env Legal')],
    ['a merge key', example + '<<: { a: 1 }\n'],
    ['an older YAML version', '%YAML 1.1\n---\n' + example],
    ['a tag directive', '%TAG ! tag:example.com,2000:\n---\n' + example],
    ['a second document', example + '---\na: 1\n'],
    ['a list as a key', example + '? [a]\n: 1\n'],
    ['part of a unit', example.replace('amount: 500', 'amount: 500.5')],
    ['not a number', example.replace('amount: 500', 'amount: .nan')],
    ['an inexact number', example.replace('includes: 1000', 'includes: 9007199254740993')],
    ['a prototype', example + '__proto__: { admin: true }\n'],
    ['nothing', ''],
    ['open brackets', '['.repeat(60_000)],
    ['a deep list', '- '.repeat(30_000)],
    ['many commas', '[' + ','.repeat(60_000)],
    ['many keys', 'a:\n'.repeat(20_000)],
    ['many quotes', '"a" '.repeat(15_000)],
    ['too much text', '#'.repeat(70_000)],
    ['no text', 5 as unknown as string],
  ]
  it.each(refused)('%s', (_name, text) => {
    const start = performance.now()
    const { definition, problems } = parseDefinition(text)
    expect(definition).toBeUndefined()
    expect(problems).not.toEqual([])
    expect(performance.now() - start).toBeLessThan(10_000)
  })

  it('and names the line', () => {
    const { problems } = parseDefinition('a: 1\nb: 2\na: 3\n')
    expect(problems).toEqual([
      { code: 'yaml', path: '', message: 'Line 3: Remove the repeated key.' },
    ])
  })
})

describe('digest', () => {
  /** A repeatable random order, so that a failure can be repeated. */
  const shuffled = (seed: number) => {
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    const shuffle = (value: any): any => {
      if (Array.isArray(value)) return value.map(shuffle)
      if (value === null || typeof value !== 'object') return value
      const rows = Object.entries(value).map(
        ([key, item]) => [random(), key, shuffle(item)] as const
      )
      rows.sort(([a], [b]) => a - b)
      return Object.fromEntries(rows.map(([, key, item]) => [key, item]))
    }
    return shuffle
  }

  it('is the same for every order of fields, in YAML and in JSON', async () => {
    for (const original of [vendorChecks(), parseDefinition(example).definition!]) {
      const expected = await digest(original)
      expect(expected).toMatch(/^sha256:[0-9a-f]{64}$/)
      for (let seed = 1; seed <= 50; seed++) {
        const value = shuffled(seed)(original)
        for (const text of [
          stringify(value),
          JSON.stringify(value),
          JSON.stringify(value, null, 2),
        ]) {
          const { definition, problems } = parseDefinition(text)
          expect(problems).toEqual([])
          expect(await digest(definition!)).toBe(expected)
        }
      }
    }
  })

  it('changes with any value, and with the order of a list', async () => {
    const all = [
      vendorChecks(),
      edited((d) => (d.name = 'Vendor checks')),
      edited((d) => (d.offers.checks.price.amount = 901)),
      edited((d) => d.product.sources.Company.indexes.reverse()),
    ]
    expect(new Set(await Promise.all(all.map(digest))).size).toBe(all.length)
  })

  it('rejects what is not plain data', async () => {
    await expect(digest(edited((d) => (d.free.uses = NaN)))).rejects.toThrow('free.uses')
  })
})

describe('check-startup', () => {
  const folder = mkdtempSync(join(tmpdir(), 'check-startup-'))
  afterAll(() => rmSync(folder, { recursive: true }))
  const write = (name: string, value: unknown) => {
    writeFileSync(join(folder, name), JSON.stringify(value))
    return join(folder, name)
  }
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [file('bin/check-startup.mjs'), ...args], { encoding: 'utf8' })

  it('prints the digest of a valid file', async () => {
    const { status, stdout, stderr } = run(file('examples/legal-entities.yaml'))
    const expected = await digest(parseDefinition(example).definition!)
    expect({ status, stdout, stderr }).toEqual({ status: 0, stdout: expected + '\n', stderr: '' })
  })

  it('compares the code of a source with its digest', () => {
    const code = 'identifier-check.mjs'
    const fixture = file('test/identifier-check/identifier-check.yaml')
    expect(run(fixture)).toMatchObject({ status: 0, stderr: '' })

    const text = readFileSync(fixture, 'utf8')
    const right = /sha256:[0-9a-f]{64}/.exec(text)![0]
    const inside = join(folder, 'inside')
    mkdirSync(inside)
    const definition = join(inside, 'startup.yaml')
    writeFileSync(definition, text)
    expect(run(definition).stderr).toContain('(code-missing)')
    symlinkSync(file(`test/identifier-check/${code}`), join(inside, code))
    expect(run(definition).stderr).toContain('(code-outside)')
    rmSync(join(inside, code))
    copyFileSync(file(`test/identifier-check/${code}`), join(inside, code))
    expect(run(definition).status).toBe(0)
    writeFileSync(definition, text.replace(right, 'sha256:' + '0'.repeat(64)))
    const { status, stderr } = run(definition)
    expect(status).toBe(1)
    expect(stderr).toContain(`product.sources.IdentifierCheck.digest: Write ${right}`)
  })

  it('refuses code that does not parse or that is not all in one file', () => {
    const fixture = readFileSync(file('test/identifier-check/identifier-check.yaml'), 'utf8')
    const place = mkdtempSync(join(folder, 'code-'))
    const check = (code: string, name = 'identifier-check.mjs') => {
      const hash = createHash('sha256').update(code).digest('hex')
      writeFileSync(join(place, name), code)
      const text = fixture
        .replace(/sha256:\w+/, 'sha256:' + hash)
        .replace('identifier-check.mjs', name)
      writeFileSync(join(place, 'startup.yaml'), text)
      const { status, stdout, stderr } = run(join(place, 'startup.yaml'))
      if (status) expect(stdout).toBe('')
      return /\((code-[a-z]+)\)/.exec(stderr)?.[1] ?? status
    }
    const fine = 'export default { fetch: () => Response.json({ rows: Array.from([]) }) }\n'
    expect(check(fine)).toBe(0)
    expect(check(fine, 'check.js')).toBe(0)
    expect(check(fine + '// important: data from the register, as required\n')).toBe(0)
    expect(check('export default {')).toBe('code-syntax')
    expect(check('export default { a: 1 as number }')).toBe('code-syntax')
    const marker = join(place, 'ran')
    const runs = `process.getBuiltinModule('fs').writeFileSync(${JSON.stringify(marker)}, '')\n`
    expect(check(runs + fine)).toBe(0)
    expect(existsSync(marker)).toBe(false)
    for (const more of [
      "import a from './a.mjs'",
      "const a = () => import('./a.mjs')",
      "const a = () => import/**/('./a.mjs')",
      '// Needs no import',
      "const a = () => require('./a')",
      "const a = () => require /**/ ('./a')",
      "export { a } from './a.mjs'",
      "export * from'./a.mjs'",
      "export * from/**/'./a.mjs'",
      "export * from // a\n'./a.mjs'",
    ]) {
      expect(check(fine + more), more).toBe('code-imports')
    }
  })

  it('prints problems and fails', () => {
    const first = write('first.json', vendorChecks())
    const broken = run(
      write(
        'broken.json',
        edited((d) => (d.name = ''))
      )
    )
    expect(broken.status).toBe(1)
    expect(broken.stderr).toContain('name: Write some text, not "". (wrong-type)')
    const changed = run(
      write(
        'changed.json',
        edited((d) => (d.name = 'New'))
      ),
      '--previous',
      first
    )
    expect(changed.status).toBe(1)
    expect(changed.stderr).toContain('(release-needed)')
    expect(run(first, '--previous', first).status).toBe(0)
    for (const args of [[], ['missing.yaml'], [first, first], [first, '--other']]) {
      expect(run(...args)).toMatchObject({ status: 1, stdout: '' })
    }
  })
})

it('loads only the checks', () => {
  const script = `
    import { registerHooks } from 'node:module'
    registerHooks({ load: (url, context, next) => (console.log(url), next(url, context)) })
    await import(${JSON.stringify(new URL('../dist/definition.js', import.meta.url).href)})`
  const loaded = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    encoding: 'utf8',
  })
  const own = loaded.split('\n').filter((url) => url.startsWith('file:') && !url.includes('/yaml/'))
  const packages = own.map((url) => /\/packages\/(.*)\.js$/.exec(url)?.[1]).sort()
  expect(packages).toEqual([
    'autonomous-startups/dist/definition',
    'autonomous-startups/dist/definition-change',
    'business-as-code/dist/finance/offer',
    'business-as-code/dist/finance/wire',
    'digital-products/dist/definition',
    'graphdl/dist/definition',
    'graphdl/dist/dependency-graph',
    'graphdl/dist/graph',
    'graphdl/dist/ids/canonical-json',
    'graphdl/dist/relationship',
    'graphdl/dist/validate',
  ])
})
