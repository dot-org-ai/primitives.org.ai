import assert from 'node:assert/strict'
import test from 'node:test'
import { compileStructuredFeature, toGherkin } from 'digital-specs'
import { typeProbe } from './type-probe.mjs'

const predicates = {
  'pages@1': {
    given: { site: 'I am on the <value> site' },
    when: { readPost: 'I read post "<value>"', preview: 'I preview post "<value>"' },
    then: {
      title: 'the post API returns the title "<value>"',
      status: { type: 'number', pattern: 'the status is <value>' },
      cached: { type: 'boolean', pattern: 'cached is <value>' },
    },
  },
}
const assertions = {
  'pages/response@1': {
    inputs: { expected: 'string', status: 'number' },
    then: [
      { title: '<expected>' },
      { use: 'pages/http@1', with: { code: '<status>', cached: false } },
    ],
  },
  'pages/http@1': {
    inputs: { code: 'number', cached: 'boolean' },
    then: { status: '<code>', cached: '<cached>' },
  },
}
const response = { use: 'pages/response@1', with: { expected: '<title>', status: 200 } }
const scenario = {
  scenario: 'Read the <surface> announcement',
  given: { site: '<surface>' },
  when: { readPost: 'launch' },
  then: response,
  examples: [
    { surface: 'preview', title: 'Doors open Friday' },
    { surface: 'production', title: 'Doors open Monday' },
  ],
}
const feature = { feature: 'Announcements', vocabulary: ['pages@1'], scenarios: [scenario] }
const vocabulary = {
  id: 'pages@1',
  steps: [
    { phase: 'given', pattern: 'I am on the {site} site', op: 'Page.site' },
    { phase: 'when', pattern: 'I read post "{post}"', op: 'Page.read' },
    { phase: 'then', pattern: 'the post API returns the title "{title}"', op: 'Page.title' },
    { phase: 'then', pattern: 'the status is {status}', op: 'Page.status' },
    { phase: 'then', pattern: 'cached is {cached}', op: 'Page.cache' },
  ],
}
const render = (fields, options = {}) =>
  toGherkin(
    {
      ...feature,
      scenarios: [{ scenario: 'Read', then: { status: 200 }, ...fields }],
    },
    { predicates, assertions, ...options }
  )

test('projects typed maps and nested assertions onto the host vocabulary before expanding examples', () => {
  const plan = compileStructuredFeature(feature, { vocabulary, predicates, assertions })
  assert.deepEqual(
    plan.cases.map((c) => c.steps.map((s) => s.args)),
    [
      [
        { site: 'preview' },
        { post: 'launch' },
        { title: 'Doors open Friday' },
        { status: '200' },
        { cached: 'false' },
      ],
      [
        { site: 'production' },
        { post: 'launch' },
        { title: 'Doors open Monday' },
        { status: '200' },
        { cached: 'false' },
      ],
    ]
  )
  assert.equal(
    toGherkin(feature, { predicates, assertions }),
    toGherkin({
      ...feature,
      scenarios: [
        {
          ...scenario,
          given: 'I am on the <surface> site',
          when: 'I read post "launch"',
          then: [
            'the post API returns the title "<title>"',
            'the status is 200',
            'cached is false',
          ],
        },
      ],
    })
  )
  assert.throws(
    () =>
      compileStructuredFeature(feature, {
        vocabulary: { ...vocabulary, steps: vocabulary.steps.slice(0, 4) },
        predicates,
        assertions,
      }),
    /unknown step/
  )
})

test('ordered action arrays, independent fields, literal replacements and repeated references', () => {
  const ref = { use: 'pages/http@1', with: { code: 200, cached: true } }
  const result = render({
    when: [{ preview: 'launch' }, { readPost: 'launch' }],
    then: [ref, { title: '$&' }, ref],
  })
  assert.match(result, /When I preview post "launch"\n {4}And I read post "launch"/)
  assert.match(result, /And the post API returns the title "\$&"/)
  assert.equal(result.match(/cached is true/g).length, 2)
  assert.throws(() => render({ when: { preview: 'a', readPost: 'b' } }), /Order multiple actions/)
})

test('rejects undeclared fields, inactive vocabularies, ambiguous predicates and unsafe substitutions', () => {
  const extra = { ...predicates, 'other@1': predicates['pages@1'] }
  assert.equal(render({}, { predicates: extra }), render({}))
  assert.throws(
    () =>
      toGherkin({ ...feature, vocabulary: Object.keys(extra) }, { predicates: extra, assertions }),
    /Ambiguous/
  )
  assert.throws(
    () => render({}, { predicates: { 'other@1': predicates['pages@1'] } }),
    /Unknown then predicate/
  )
  for (const fields of [
    { given: { readPost: 'wrong phase' } },
    { when: { use: 'pages/http@1' } },
    { when: {} },
    { then: { cached: 'false' } },
    { then: { status: '200' } },
    { then: { status: Infinity } },
    { then: { status: 200, unbound: 2 } },
    { then: { title: 'text\n    Then forged' } },
    { then: { title: { operator: 'foo' } } },
    { then: { ...response, status: 123 } },
  ])
    assert.throws(() => render(fields))
  for (const status of [
    'no placeholder',
    'status <unbounded>',
    'status <value>\n  Then another',
    'status <value> <value>',
    { type: 'number', pattern: 'status <value>', op: 'Override' },
  ])
    assert.throws(() => render({}, { predicates: { 'pages@1': { then: { status } } } }))
})

test('nested forwarding rejects cycles, unbound or unused inputs, and wrong forwarded types', () => {
  const then = { use: 'a@1' }
  const a = { then: { use: 'b@1' } }
  assert.throws(() => render({ then }, { assertions: { 'a@1': a } }), /Unknown assertion b@1/)
  assert.throws(() => render({ then }, { assertions: { 'a@1': a, 'b@1': { then } } }), /Cyclic/)
  for (const value of ['<wrong>', 'code <status>', '200', true, '<expected>']) {
    const broken = {
      ...assertions,
      'pages/response@1': {
        ...assertions['pages/response@1'],
        then: { use: 'pages/http@1', with: { code: value, cached: false } },
      },
    }
    assert.throws(() => toGherkin(feature, { predicates, assertions: broken }), /input/)
  }
  const unused = { inputs: { code: 'number' }, then: { status: 200 } }
  assert.throws(
    () => render({ then: { use: 'a@1', with: { code: 201 } } }, { assertions: { 'a@1': unused } }),
    /Unused/
  )
})

test('limits nested and repeated expansion and oversized output', () => {
  for (const [length, copies] of [
    [35, 1],
    [15, 2],
  ]) {
    const tree = Object.fromEntries(
      Array.from({ length }, (_, i) => [
        'a' + i + '@1',
        { then: i + 1 === length ? 'done' : Array(copies).fill({ use: 'a' + (i + 1) + '@1' }) },
      ])
    )
    assert.throws(() => render({ then: { use: 'a0@1' } }, { assertions: tree }), /expansion limit/)
  }
  assert.throws(() => render({ then: Array(1024).fill('x'.repeat(1024)) }), /expansion limit/)
  assert.throws(
    () => render({ then: '<id>'.repeat(1025), examples: [{ id: 'x'.repeat(1024) }] }),
    /Examples expansion limit/
  )
  assert.throws(
    () =>
      render(
        { then: { use: 'a@1', with: { x: 'x'.repeat(1024) } } },
        { assertions: { 'a@1': { inputs: { x: 'string' }, then: '<x>'.repeat(100) } } }
      ),
    /expansion too large/
  )
})

test('MDXLD-compatible data types and inferred predicate names and values', () => {
  const prelude = `import type { FeatureFor, LinkedFeature, LinkedAssertion, Predicates } from 'digital-specs/feature'
    const predicates = ${JSON.stringify(predicates)} as const satisfies Predicates
    type PageFeature = FeatureFor<typeof predicates>
    type Frontmatter<T extends Record<string, unknown>> = {data: T}
    type F = Frontmatter<LinkedFeature>
    type A = Frontmatter<LinkedAssertion>
  `
  const example = (fields) =>
    prelude +
    'const data: PageFeature = ' +
    JSON.stringify({ ...feature, scenarios: [{ ...scenario, ...fields }] })
  const probe = typeProbe(
    import.meta.url,
    {
      valid: example({ then: { status: 200, cached: false } }),
      composed: example({}),
      unknown: example({ given: { account: 'abc' } }),
      wrong: example({ then: { status: '200' } }),
      actions: example({ when: { readPost: 'launch', preview: 'launch' } }),
    },
    { rejectionCodes: [2322, 2353] }
  )
  for (const name of ['valid', 'composed']) assert.equal(probe(name), true)
  for (const name of ['unknown', 'wrong', 'actions']) assert.equal(probe(name), false)
})
