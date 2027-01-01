import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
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
import { coded, sample, sampleText } from './definition.fixture.js'

const file = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url))

type Change = (draft: any) => unknown
const edited = (change: Change, draft = sample()) => {
  change(draft)
  return draft
}
const names = (problems: readonly { code: string; path: string }[]) =>
  problems.map(({ code, path }) => `${code} ${path}`)

const PAID = 'Thing.detail(id)'
const op = (label: string, rest = '') => `product.operations["${label}"]${rest}`

it('accepts a definition with steps, one in YAML, and one that gives and sells nothing', () => {
  expect(parseDefinition(sampleText)).toMatchObject({ definition: { name: 'Text' }, problems: [] })
  expect(checkDefinition(sample())).toEqual([])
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
  d.product.cases = JSON.parse(text.replace(/thing-\d|label-\d/g, '2026-01-31'))
}

describe('checkDefinition refuses', () => {
  const refused: [string, Change, ...string[]][] = [
    [
      'a result declared nowhere',
      (d) => (d.product.operations[PAID].returns = 'Missing'),
      `undeclared-type ${op(PAID, '.returns')}`,
    ],
    [
      'steps out of order',
      (d) => d.product.operations[PAID].steps.reverse(),
      `step-order ${op(PAID, '.steps[0].with.id')}`,
      `wrong-result ${op(PAID, '.returns')}`,
    ],
    [
      'an offer that covers a missing operation',
      (d) => {
        delete d.product.operations[PAID]
        delete d.product.cases['Thing.detail']
      },
      'unknown-operation offers.basic.covers[0]',
    ],
    [
      'an offer that covers an operation for anyone',
      (d) => d.offers.basic.covers.push('Thing.get'),
      'covers-anyone offers.basic.covers[1]',
    ],
    [
      'an offer without a ceiling',
      (d) => delete d.offers.basic.ceiling,
      'missing-field offers.basic.ceiling',
    ],
    [
      'a ceiling below the price',
      (d) => (d.offers.basic.ceiling.amount = 899),
      'ceiling-below-price offers.basic.ceiling.amount',
    ],
    [
      'a ceiling in another currency',
      (d) => (d.offers.basic.ceiling.currency = 'EUR'),
      'ceiling-currency offers.basic.ceiling.currency',
    ],
    ['another format', (d) => (d.format = 2), 'wrong-value format'],
    ['another type', (d) => (d.$type = 'Part'), 'wrong-value $type'],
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
      (d) => (d.offers.basic.revision = 1_000_001),
      'wrong-type offers.basic.revision',
    ],
    ['a claim of 31 days', (d) => (d.claim.within = '31 days'), 'too-long claim.within'],
    ['a claim of 721 hours', (d) => (d.claim.within = '721 hours'), 'too-long claim.within'],
    ['a vague claim', (d) => (d.claim.within = 'a day'), 'wrong-value claim.within'],
    ['free without uses', (d) => (d.free.uses = 0), 'wrong-type free.uses'],
    ['another period', (d) => (d.free.per = 'week'), 'wrong-value free.per'],
    ['an $id that is no address', (d) => (d.$id = 'test'), 'wrong-value $id'],
    ['a host with a path', (d) => (d.host = 'https://a.example/b'), 'wrong-value host'],
    [
      'a seller with spaces',
      (d) => (d.business.seller = 'Two words'),
      'wrong-value business.seller',
    ],
    [
      'a list, which is reserved',
      (d) => (d.types.Thing.note = 'string[]'),
      'reserved-type types.Thing.note',
    ],
    [
      'an operation that nobody can call',
      (d) => delete d.free,
      `unreachable ${op('Part.get(id)')}`,
      `unreachable ${op('Part.find(label, state?)')}`,
    ],
    [
      'offers in two currencies',
      (d) => {
        const euros = { currency: 'EUR', amount: 900 }
        d.offers.more = { ...d.offers.basic, price: euros, ceiling: euros }
      },
      'mixed-currency offers.more.price.currency',
    ],
    [
      'two types that differ only in capitals',
      (d) => (d.types.ThinG = { id: 'string' }),
      'similar-name types.ThinG',
    ],
    ['a long $id', (d) => (d.$id = 'https://a.example/' + 'a'.repeat(239)), 'too-long $id'],
    ...['a?b', 'a#b', 'a@b', 'a\\b', '?', '#'].map((end): [string, Change, string] => [
      `an $id that ends in ${end}`,
      (d) => (d.$id = 'https://a.example/' + end),
      'wrong-value $id',
    ]),
    [
      'a long name of an offer',
      (d) => (d.offers['a'.repeat(65)] = d.offers.basic),
      `wrong-name offers.${'a'.repeat(65)}`,
    ],
    ['a short description', (d) => (d.description = 'Too short.'), 'too-short description'],
    ['a hidden character', (d) => (d.name = 'Te\u202ets'), 'hidden-character name'],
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
      (d) => (d.offers.constructor = d.offers.basic),
      'wrong-name offers.constructor',
    ],
  ]
  it.each(refused)('%s', (_name, change, ...problems) => {
    expect(names(checkDefinition(edited(change)))).toEqual(problems)
  })

  it.each([
    ...['string!', 'string#', 'string = "a"', 'text', 'bool', 'email', 'decimal(10,2)', 'json'],
    ...['list<string>', 'map<string, int>', '->Thing', 'Thing', 'Thing.id', 'string []'],
    ...['String', 'string??', ' string', 'string ', 'int[]', 'datetime!'],
  ])('a field of type %s', (type) => {
    const draft = edited((d) => (d.types.Part.state = type))
    expect(new Set(checkDefinition(draft).map(({ path }) => path))).toEqual(
      new Set(['types.Part.state'])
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
    for (const support of ['help@test.example', 'https://test.example/help']) {
      const draft = edited((d) => Object.assign(d.business, { support, refunds: 'Second text.' }))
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
    visit(sample(), '', ({ path }) => places.push(path))
    expect(places.length).toBeGreaterThan(30)
    for (const place of places) {
      const draft = sample()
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
      d.types.Part.state = 'sting'
      d.offers.basic.every = 'once'
    })
    expect(names(checkDefinition(draft))).toEqual([
      'not-data free.uses',
      'wrong-type name',
      'wrong-field-type types.Part.state',
      'missing-field offers.basic.expires',
    ])
  })

  it('any value in any place, without throwing', () => {
    const cycle: any = {}
    cycle.self = cycle
    const nothing = {}
    const values = [null, undefined, NaN, -1, 1.5, [], nothing, [null], () => 1, cycle, new Date()]
    for (const value of values) {
      expect(checkDefinition(value)).not.toEqual([])
      for (const key of Object.keys(sample())) {
        const draft = { ...sample(), [key]: value }
        // A definition may sell nothing
        const empty = key === 'offers' && value === nothing
        expect(checkDefinition(draft).length > 0, key).toBe(!empty)
      }
      for (const key of Object.keys(sample().offers.basic)) {
        const draft = edited((d) => (d.offers.basic[key] = value))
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
  const found = (draft: unknown, previous: unknown = sample()) =>
    names(checkChange(previous, draft))
  const needsRevision = ['revision-needed offers.basic.revision']
  const needsVersion = (path: string) => [`version-needed ${path}`]

  it('accepts no change, and a change with a higher release', () => {
    expect(found(sample())).toEqual([])
    expect(found(next((d) => (d.name = 'Other')))).toEqual([])
    expect(found(next((d) => (d.product.release = 9)))).toEqual([])
  })

  it('refuses any change without a higher release', () => {
    expect(found(edited((d) => (d.host = 'new.example')))).toEqual([
      'release-needed product.release',
    ])
    const previous = next(() => {})
    expect(found(sample(), previous)).toEqual(['release-needed product.release'])
  })

  it('refuses another $id', () => {
    const draft = next((d) => (d.$id = 'https://example.com/other'))
    expect(found(draft)).toEqual(['id-changed $id'])
  })

  const promises: [string, Change][] = [
    [
      'price',
      (d) => (d.offers.basic.ceiling = d.offers.basic.price = { currency: 'USD', amount: 1000 }),
    ],
    ['terms', (d) => (d.offers.basic.terms = 'Other terms.')],
    ['included amount', (d) => (d.offers.basic.includes = 90)],
    ['covered operations', (d) => d.offers.basic.covers.push('Part.get')],
    [
      'steps of a covered operation',
      (d) => {
        // The result has the same type, but nothing looks at the thing any more
        d.product.operations[PAID].steps.shift()
        d.product.operations[PAID].steps[0].with.id = 'input.id'
      },
    ],
    ['source behind a step', (d) => (d.product.sources.Part.dataset = 'https://example.com/other')],
    ['limits of a source', (d) => (d.product.sources.Thing.limits = 'Only some.')],
    ['refresh of a source', (d) => (d.product.sources.Thing.refresh = '30 days')],
  ]
  it.each(promises)('needs a higher revision for a change of the %s', (_name, change) => {
    expect(found(next(change))).toEqual(needsRevision)
    const revised = (revision: number) =>
      next((d) => {
        change(d)
        d.offers.basic.revision = revision
      })
    expect(found(revised(2))).toEqual([])
    expect(found(revised(3))).toEqual([])
    const second = edited((d) => (d.offers.basic.revision = 2))
    expect(found(next(change), second)).toEqual(['revision-down offers.basic.revision'])
  })

  const sellsFind: Change = (d) => (d.offers.basic.covers = ['Part.find'])
  it('counts no index that no operation uses, and no credit', () => {
    const wider = (d: any) => {
      sellsFind(d)
      d.types.Part.extra = 'string'
      d.product.sources.Part.indexes.push('extra')
      d.product.sources.Part.credit = 'Someone else'
    }
    expect(found(next(wider), edited(sellsFind))).toEqual([])
    const narrower = next((d) => {
      wider(d)
      d.product.sources.Part.indexes.pop()
    })
    expect(found(narrower, edited(wider))).toEqual([])
  })

  it('compares durations by their length', () => {
    const refresh = (text: string) => next((d) => (d.product.sources.Part.refresh = text))
    expect(found(refresh('168 hours'))).toEqual([])
    expect(found(refresh('169 hours'))).toEqual(needsRevision)
  })

  it('counts another seller for every offer', () => {
    const two = (d: any) => (d.offers.more = { ...d.offers.basic, covers: ['Part.get'] })
    const draft = next((d) => {
      two(d)
      d.business.seller = 'another-seller'
    })
    expect(found(draft, edited(two))).toEqual([
      ...needsRevision,
      'revision-needed offers.more.revision',
    ])
  })

  it('counts a changed, new or removed refund for every offer, but no support address', () => {
    const refunds = (text?: string) => (d: any) => {
      d.offers.more = { ...d.offers.basic, covers: ['Part.get'] }
      if (text) d.business.refunds = text
    }
    const [none, short, long] = [refunds(), refunds('First text.'), refunds('Second text.')]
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
    expect(found(next(retype('Part', 'state')))).toEqual(needsRevision)
    // The input of Thing.detail is a field of Thing, while its result is a Part
    const code = (d: any) => {
      dated(d)
      const digest = 'sha256:' + 'a'.repeat(64)
      d.product.sources.Thing = { code: './a.mjs', digest, key: ['id'] }
      d.product.operations[PAID] = {
        returns: 'Part',
        description: 'One.',
        access: 'key',
      }
    }
    const draft = next((d) => {
      code(d)
      retype('Thing', 'id')(d)
    })
    expect(found(draft, edited(code))).toEqual(needsRevision)
  })

  it('counts a change of the code', () => {
    const coded = (digit: string) => (d: any) => {
      const { key } = d.product.sources.Thing
      d.product.sources.Thing = { code: './a.mjs', digest: 'sha256:' + digit.repeat(64), key }
    }
    expect(found(next(coded('b')), edited(coded('a')))).toEqual(needsRevision)
    expect(found(next(coded('a')), edited(coded('a')))).toEqual([])
  })

  it('ends the only offer with a new release alone', () => {
    const { free: _, ...first }: any = parseDefinition(sampleText).definition!
    const ended = (release: number) =>
      edited((d) => {
        d.product.release = release
        d.offers.basic.ended = true
      }, structuredClone(first))
    expect(checkDefinition(ended(2))).toEqual([])
    expect(found(ended(2), first)).toEqual([])
    expect(found(ended(1), first)).toEqual(['release-needed product.release'])
    expect(found({ ...first, product: { ...first.product, release: 3 } }, ended(2))).toEqual([])
    // What it covers still counts
    const without = edited((d) => {
      const label = Object.keys(d.product.operations).find((name) => name.includes('.find('))!
      delete d.product.operations[label]
      delete d.product.cases['Thing.find']
      d.offers.basic.covers.pop()
    }, ended(3))
    expect(takenAway(ended(2), without)).toMatchObject([{ operation: 'Thing.find' }])
  })

  it('takes a version, a release and a revision of 1,000,000', () => {
    const highest = edited((d) => {
      d.product.version = 1_000_000
      d.product.release = 1_000_000
      d.offers.basic.revision = 1_000_000
    })
    expect(checkDefinition(highest)).toEqual([])
  })

  it.each(['30 days', '720 hours', '43200 minutes'])('takes a claim of %s', (within) => {
    expect(checkDefinition(edited((d) => (d.claim.within = within)))).toEqual([])
  })

  it('starts a new offer at any revision, and lets an offer go', () => {
    const renamed = (revision: number) =>
      next((d) => (d.offers = { more: { ...d.offers.basic, revision } }))
    expect(found(renamed(1))).toEqual([])
    expect(found(renamed(2))).toEqual([])
  })

  it('accepts revisions that are higher than in each of two earlier releases', () => {
    const release = (number: number, change: Change) =>
      edited((d) => {
        d.product.release = number
        d.offers = { a: d.offers.basic, b: structuredClone(d.offers.basic) }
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
      found(next((d) => (d.product.operations['Part.find(label, state?)'].limit = 5)))
    ).toEqual([])
  })

  const FIND = 'Part.find(label, state?)'
  const rename = (d: any, to: string) => {
    d.product.operations[to] = d.product.operations[FIND]
    delete d.product.operations[FIND]
  }
  const breaking: [string, Change, string][] = [
    [
      'removed operation',
      (d) => {
        delete d.product.operations[FIND]
        delete d.product.cases['Part.find']
      },
      op(FIND),
    ],
    [
      'input that becomes required',
      (d) => {
        rename(d, 'Part.find(label, state)')
        for (const scene of ['hit', 'miss']) d.product.cases['Part.find'][scene].with.state = 'a'
      },
      op('Part.find(label, state)'),
    ],
    ['removed input', (d) => rename(d, 'Part.find(label)'), op('Part.find(label)')],
    ['removed field', (d) => delete d.types.Thing.note, 'types.Thing.note'],
    ['changed field', (d) => (d.types.Thing.note = 'string'), 'types.Thing.note'],
    ['tighter access', (d) => (d.product.operations[FIND].access = 'account'), op(FIND, '.access')],
  ]
  it.each(breaking)('needs a higher version for a %s', (_name, change, path) => {
    // The paid operation reads a thing, so a change of that type needs a revision as well
    const revision = path.startsWith('types') ? needsRevision : []
    expect(found(next(change))).toEqual([...needsVersion(path), ...revision])
    const raised = next((d) => {
      change(d)
      d.product.version = 2
      d.offers.basic.revision = 2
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
    expect(names(checkChange(undefined, sample()))).toEqual(['not-data previous'])
  })
})

describe('takenAway', () => {
  const FIND = 'Part.find(label, state?)'
  const before = edited((d) => {
    dated(d)
    d.offers.basic.covers = ['Part.find', 'Thing.detail']
  })
  const after = (change: Change) => edited(change, structuredClone(before))
  const rename = (to: string) => (d: any) => {
    d.product.operations[to] = d.product.operations[FIND]
    delete d.product.operations[FIND]
    if (to.endsWith('state)')) {
      for (const scene of ['hit', 'miss']) d.product.cases['Part.find'][scene].with.state = 'a'
    }
  }
  const remove = (d: any) => {
    delete d.product.operations[FIND]
    delete d.product.cases['Part.find']
    d.offers.basic.covers.shift()
  }

  const lost: [string, Change, string[], string[]?][] = [
    ['a removed operation', remove, ['The operation is removed.']],
    [
      'a removed field',
      (d) => {
        delete d.types.Part.state
        d.product.sources.Part.indexes.pop()
        rename('Part.find(label)')(d)
      },
      ['"state" is no longer returned.', 'The input "state" is no longer taken.'],
      ['"state" is no longer returned.'],
    ],
    [
      'a field of another type',
      (d) => (d.types.Part.label = 'date'),
      ['"label" changes from string to date.', 'The input "label" changes from string to date.'],
      ['"label" changes from string to date.'],
    ],
    [
      'a field that becomes optional',
      (d) => (d.types.Part.state = 'string?'),
      ['"state" can be absent.'],
      ['"state" can be absent.'],
    ],
    [
      'an input that becomes required',
      rename('Part.find(label, state)'),
      ['The input "state" is required.'],
    ],
    ['a removed input', rename('Part.find(label)'), ['The input "state" is no longer taken.']],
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
  it.each(lost)('names %s', (_name, change, find, detail) => {
    expect(takenAway(before, after(change))).toEqual([
      { operation: 'Part.find', reasons: find },
      ...(detail ? [{ operation: 'Thing.detail', reasons: detail }] : []),
    ])
  })

  const kept: [string, Change][] = [
    ['source', (d) => (d.product.sources.Part.dataset = 'https://example.com/other')],
    [
      'refresh, limits and credit',
      (d) => {
        Object.assign(d.product.sources.Part, {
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
        d.product.sources.Part = { code: './a.mjs', digest, key: ['id'] }
      },
    ],
    [
      'steps',
      (d) => {
        d.product.operations[PAID].steps.shift()
        d.product.operations[PAID].steps[0].with.id = 'input.id'
      },
    ],
    [
      'higher limit, looser access and new optional input',
      (d) => {
        d.product.operations[FIND].limit = 50
        d.product.operations[FIND].access = 'anyone'
        d.offers.basic.covers.shift()
        d.product.sources.Part.indexes.push('id')
        rename('Part.find(label, state?, id?)')(d)
      },
    ],
    ['new field', (d) => (d.types.Part.extra = 'string?')],
    ['field that is always present', (d) => (d.types.Thing.note = 'string')],
    [
      'price, seller and offer',
      (d) => {
        d.business.seller = 'another'
        delete d.offers.basic
      },
    ],
    ['operation that is not covered', (d) => delete d.types.Thing.note],
  ]
  it.each(kept)('leaves out a changed %s', (_name, change) => {
    expect(takenAway(before, after(change))).toEqual([])
  })

  it('looks at other operations, if they are named', () => {
    const unsold = after((d) => (d.offers = {}))
    const gone = edited(
      remove,
      edited((d) => d.offers.basic.covers.unshift('Part.find'))
    )
    expect(takenAway(unsold, gone)).toEqual([])
    expect(takenAway(unsold, gone, ['Part.find'])).toHaveLength(1)
  })

  it('compares with the release that it is given', () => {
    // The first has an operation that the second and third do not have
    const second = after(remove)
    const third = edited((d) => (d.name = 'Other'), structuredClone(second))
    const live = before.offers.basic.covers
    expect(takenAway(second, third, live)).toEqual([])
    expect(takenAway(before, third, live)).toMatchObject([{ operation: 'Part.find' }])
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
    ['a repeated key', sampleText + 'name: Other\n'],
    ['a repeated key in one line', sampleText.replace('{ id: thing', '{ id: a, id: thing')],
    ['an anchor', sampleText.replace('name: Text', 'name: &a Text')],
    [
      'an alias',
      sampleText.replace('uses: 100', 'uses: &n 100').replace('format: 1', 'format: *n'),
    ],
    ['a tag', sampleText.replace('name: Text', 'name: !!str Text')],
    ['another tag', sampleText.replace('name: Text', 'name: !env Text')],
    ['a merge key', sampleText + '<<: { a: 1 }\n'],
    ['an older YAML version', '%YAML 1.1\n---\n' + sampleText],
    ['a tag directive', '%TAG ! tag:example.com,2000:\n---\n' + sampleText],
    ['a second document', sampleText + '---\na: 1\n'],
    ['a list as a key', sampleText + '? [a]\n: 1\n'],
    ['part of a unit', sampleText.replace('amount: 500', 'amount: 500.5')],
    ['not a number', sampleText.replace('amount: 500', 'amount: .nan')],
    ['an inexact number', sampleText.replace('includes: 1000', 'includes: 9007199254740993')],
    ['a prototype', sampleText + '__proto__: { admin: true }\n'],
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
    for (const original of [sample(), parseDefinition(sampleText).definition!]) {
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
      sample(),
      edited((d) => (d.name = 'test')),
      edited((d) => (d.offers.basic.price.amount = 901)),
      edited((d) => d.product.sources.Part.indexes.reverse()),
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
    writeFileSync(join(folder, 'text.yaml'), sampleText)
    const { status, stdout, stderr } = run(join(folder, 'text.yaml'))
    const expected = await digest(parseDefinition(sampleText).definition!)
    expect({ status, stdout, stderr }).toEqual({ status: 0, stdout: expected + '\n', stderr: '' })
  })

  const sha256 = (code: string) => 'sha256:' + createHash('sha256').update(code).digest('hex')

  it('compares the code of a source with its digest', () => {
    const inside = join(folder, 'inside')
    mkdirSync(inside)
    const definition = join(inside, 'startup.yaml')
    const code = 'export default {}\n'
    writeFileSync(definition, coded(sha256(code)))
    expect(run(definition).stderr).toContain('(code-missing)')
    writeFileSync(join(folder, 'outside.mjs'), code)
    symlinkSync(join(folder, 'outside.mjs'), join(inside, 'code.mjs'))
    expect(run(definition).stderr).toContain('(code-outside)')
    rmSync(join(inside, 'code.mjs'))
    writeFileSync(join(inside, 'code.mjs'), code)
    expect(run(definition)).toMatchObject({ status: 0, stderr: '' })
    writeFileSync(definition, coded('sha256:' + '0'.repeat(64)))
    const { status, stderr } = run(definition)
    expect(status).toBe(1)
    expect(stderr).toContain(`product.sources.Thing.digest: Write ${sha256(code)}`)
  })

  it('refuses code that does not parse or that is not all in one file', () => {
    const place = mkdtempSync(join(folder, 'code-'))
    const check = (code: string, name = 'code.mjs') => {
      writeFileSync(join(place, name), code)
      writeFileSync(join(place, 'startup.yaml'), coded(sha256(code)).replace('code.mjs', name))
      const { status, stdout, stderr } = run(join(place, 'startup.yaml'))
      if (status) expect(stdout).toBe('')
      return /\((code-[a-z]+)\)/.exec(stderr)?.[1] ?? status
    }
    const fine = 'export default { fetch: () => Response.json({ rows: Array.from([]) }) }\n'
    expect(check(fine)).toBe(0)
    expect(check(fine, 'check.js')).toBe(0)
    expect(check(fine + '// important: data from elsewhere, as required\n')).toBe(0)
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
    const first = write('first.json', sample())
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
