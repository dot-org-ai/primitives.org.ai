# digital-specs

Write an example in ordinary business language, compile its steps into named operations, then compare a claim with a recorded observation. This private workspace pilot supplies the compiler and a deterministic JSON verifier. The host decides where observations come from.

The [workspace verification guide](../../verification/README.md) shows how to use
`digital-specs/finite` to enumerate finite domains and reachable model transitions,
pin expected results to a reviewed feature and report concrete counterexamples.

## Which release did the evidence cover?

Use `checkSubject(profile, properties, subject)` from `digital-specs/subject`
to bind a finite run to a nonempty JSON object. The host supplies the exact
feature text and a subject such as the [startup and release](../../verification/business/README.md)
under review. Pin both independently before running observers.

`replaySubject(profile, subject, report.replay)` checks the subject, model
tables and each row, then recomputes property coverage from observations.
The CLI accepts one such report or replay bundle at a time.

```sh
digital-specs-replay report.json --profile approved.feature --subject approved.json
```

Missing observations are inconclusive. Mixed subjects, duplicate rows or
unapproved model tables invalidate replay. The checksums are public and anyone
can recompute them. The host must establish the origin of evidence separately.

## What if a receipt arrives twice?

With workspace dependencies installed and `@graphdl/core` built, run this ES module from the package directory in Node 22. The observation represents a synthetic ledger count.

```js
import { compileFeature, verify } from 'digital-specs'

const source = `@vocabulary(orders:1)
Feature: Payment retries
  Scenario: A receipt is delivered twice
    Given order A is paid
    When the receipt arrives again
    Then the charge count is 1`

const vocabulary = {
  id: 'orders@1',
  steps: [
    { phase: 'given', pattern: 'order {id} is paid', op: 'Order.paid' },
    { phase: 'when', pattern: 'the receipt arrives again', op: 'Receipt.retry' },
    { phase: 'then', pattern: 'the charge count is {count}', op: 'Order.chargeCount' }
  ]
}

const plan = compileFeature(source, { uri: 'orders.feature', vocabulary })
const assertion = plan.cases[0].steps.at(-1)
const id = 'order/A/charge-count'
const result = verify({
  claims: [{ id, expected: Number(assertion.args.count) }],
  observations: [{ id, actual: 1 }]
})
console.log(result.status, result.attested) // pass false
```

Change `actual` to `2` for a failure. Try `observations: []` for an inconclusive result. Change a verb in the feature and the compiler reports the unrecognized step and its line. Run `node --test test/*.test.mjs` for the local suite.

## Write the same feature as structured data

[Payment retries](./examples/payment-retries.mdx) describes three cases using
MDXLD frontmatter. In a host with `mdxld` installed, use flat mode to keep the
three identity fields alongside the feature. The MDX body explains the policy
to readers. Compiling the frontmatter requires no MDX evaluation.

```js
import { readFileSync } from 'node:fs'
import { parse } from 'mdxld'
import { compileStructuredFeature, fromGherkin } from 'digital-specs'
import { toGherkin } from 'digital-specs/feature'

const manual = readFileSync('examples/payment-retries.mdx', 'utf8')
const { data } = parse(manual, { mode: 'flat' })
const text = toGherkin(data)
const compact = fromGherkin(text)
const compiled = compileStructuredFeature(data, { vocabulary }) // orders@1 above
console.log(data.$id, compact.scenarios.length, compiled.cases.length) // … 2 3
```

Use `Feature` for plain objects or `LinkedFeature` to require an absolute `$id`,
`$type: Feature` and `$context: https://schema.org.ai` together. A linked
document's identity stays with the host. Gherkin carries behavior, vocabulary
selectors and expanded assertion text. Source lines in the plan refer to the
rendered Gherkin. Keep the original document for identity, comments and layout.

```ts
import type { Feature, Assertions } from 'digital-specs'
import { toGherkin } from 'digital-specs/feature'

// Supplied by the host independently of the submitted feature.
const assertions = {
  'orders/charge-count@1': {
    inputs: { count: 'number' },
    then: 'the charge count is <count>',
  },
} as const satisfies Assertions

const retry = {
  feature: 'Payment retries',
  vocabulary: ['orders@1'],
  scenarios: [{
    scenario: 'Repeat delivery',
    given: 'order A is paid',
    when: 'the receipt arrives again',
    then: { use: 'orders/charge-count@1', with: { count: 1 } },
  }],
} as const satisfies Feature

const rendered = toGherkin(retry, { assertions })
```

Pass the same `assertions` record alongside `vocabulary` to
`compileStructuredFeature`. A versioned `use` key selects a template from
this record. Inputs are `string`, `number` or `boolean` and every declared
input must be supplied and used. A template may call another template with
a whole placeholder such as `<count>` to forward its typed value. Standard
string assertions can interpolate inputs within a sentence.

### Host-defined predicate maps

A host can map structured fields to the existing vocabulary. For example,
these predicates and nested assertions describe the same retry case as above.

```ts
import type { Assertions, FeatureFor, Predicates } from 'digital-specs'
import { toGherkin } from 'digital-specs/feature'

const predicates = {
  'orders@1': {
    given: { paid: 'order <value> is paid' },
    then: { charges: { type: 'number', pattern: 'the charge count is <value>' } },
  },
} as const satisfies Predicates

const assertions = {
  'orders/charge-count@1': {
    inputs: { count: 'number' },
    then: { charges: '<count>' },
  },
  'orders/retry@1': {
    inputs: { expected: 'number' },
    then: { use: 'orders/charge-count@1', with: { count: '<expected>' } },
  },
} as const satisfies Assertions

const retry = {
  feature: 'Payment retries',
  vocabulary: ['orders@1'],
  scenarios: [{
    scenario: 'Repeat delivery',
    given: { paid: 'A' },
    when: 'the receipt arrives again',
    then: { use: 'orders/retry@1', with: { expected: 1 } },
  }],
} as const satisfies FeatureFor<typeof predicates>

const rendered = toGherkin(retry, { predicates, assertions })
```

A plain pattern takes a string. Use `{ type, pattern }` to require a finite
number or boolean. The single `<value>` placeholder receives the supplied
scalar. Several fields in a `given` or `then` map produce separate steps in
field order. Use an array for ordered actions, one field per `when` map.
Unknown fields, collisions within a phase across selected vocabularies,
nested data values and reference cycles fail compilation. Hosts still bind
every rendered phrase to an approved vocabulary operation.

Keep registries independent of candidate data. No URLs are fetched and
no author code is evaluated. Pin required behavior independently. Never
import submitted TypeScript into the verifier. The compact renderer limits
nested references to 32 levels, and each feature to 4,096 reference visits,
4,096 steps after outline expansion, 16,384 characters per input line and
1,048,576 characters of generated Gherkin (UTF-16 code units). The same
size bound applies to names and steps after substituting example rows.

### Supported shape

- A scenario groups `given`, `when` and `then` in that order. Only `then` is
  required. Each phase accepts a string, a predicate map or a nonempty
  array. Extra lines render as `And`. Only `then` accepts assertion references.
- Alternatively use `steps`, a nonempty array of English steps including
  keywords. This preserves repeated action and assertion cycles and `But`.
- `examples` supplies one table of string records. Quote values such as
  `'001'` in YAML. Columns must match the `<placeholders>` in the scenario
  name and steps. Decode JSON or YAML with duplicate-key rejection.
- `digital-specs/feature` has no runtime dependencies. `fromDocument` accepts
  a Cucumber GherkinDocument before expansion. `fromGherkin` in the main
  package parses source first. Both reject constructs outside this subset,
  including policy tags, backgrounds, rules and step arguments. Keep using
  `compileFeature` for the full supported Gherkin profile.

## Compile a manual

`compileFeature` uses Cucumber to expand backgrounds and scenario outlines. Each case selects at least one host-supplied vocabulary. The tag `@vocabulary(orders:1)` selects `orders@1`. Patterns match literal text and capture strings. A domain adapter validates and converts arguments, runs operations and projects the relevant evidence. Compilation alone performs no business actions.

An embedding host with the Gherkin-enabled MDXE build can reuse the vocabulary above. Pass the expanded cases from `mdxe/gherkin` directly to `compileCases` to retain the original document lines.

```js
import { compileGherkin } from 'mdxe/gherkin'
import { compileCases } from 'digital-specs'

const manual = ['# Orders', '~~~gherkin', source, '~~~'].join('\n')
const document = compileGherkin(manual, { uri: 'orders.mdx' })
const embedded = compileCases(document, { vocabulary })
console.log(embedded.cases[0].steps.at(-1).line) // 8
```

The pilot rejects unknown or ambiguous steps, missing or unknown vocabulary selectors, step tables and doc strings. Both standalone features and full MDXE documents reject unhandled descriptions. Hosts that pass only cases must validate declarations before dropping the syntax trees.

## Propose a warning

Place `@warn` immediately above a scenario to propose an advisory check. Both compilers retain the original `name`, `tags`, `scenarioLine`, optional `exampleLine` and all operations. The compiled case has `proposedPolicy: 'warn'` only when its expanded Gherkin tags include the exact `@warn` tag. The default is `'required'`, including for misspelled tags. Standard Gherkin tag inheritance applies.

The adapter identifies the same obligation before and after a change using the domain profile ID, such as `homes-update`. Moving a source line or editing the proposed policy must preserve that identity. The independent verifier compares the proposal to its approved profile and still runs the original checks. For example, a suggested warning on a required price check can fail the contract while an incorrect price fails both HTTP and MCP. The compiler has no authority to approve the change.

## Replay a JSON file

Save this bundle as `receipt.json`. The optional CLI also accepts a report with the bundle under `replay`.

For a finite model report, pass `--profile path/to/approved.feature` to check
the entire input and expectation table before replay. The caller selects the
trusted profile separately from the report. Generic bundles like the following
example do not have a finite model profile.

```json
{
  "claims": [{ "id": "order/A/charge-count", "expected": 1 }],
  "observations": [{ "id": "order/A/charge-count", "actual": 1 }],
  "staleControl": {
    "claims": [{ "id": "order/A/charge-count", "expected": 1 }],
    "observations": [{ "id": "order/A/charge-count", "actual": 2 }]
  }
}
```

```sh
node bin/replay.mjs receipt.json
node bin/replay.mjs receipt.json --json
node bin/replay.mjs receipt.json --stale-control
```

The last command intentionally fails. Use `digital-specs-replay` when the workspace binary is linked. For a dependency-free comparison in code, import `verify` from `digital-specs/verify`.

| Result | Exit | Meaning |
| --- | ---: | --- |
| `pass` | 0 | Every required observation matches |
| `fail` | 1 | At least one value differs, even if other observations are absent |
| `inconclusive` | 2 | Observations are missing and no comparison failed |
| Input error | 2 | A diagnostic goes to stderr with no result on stdout |

Both arrays are required. Supply at least one claim. IDs must be unique within each array, nonempty strings with no surrounding whitespace. Unknown observation IDs and missing value fields are errors. Explicit `null` is evidence. Values compare exactly after sorting object keys. Extra fields inside a value, array order and JSON types matter. Use dense arrays, finite numbers and acyclic JSON objects. Represent numbers beyond JavaScript’s safe integer range as strings on both sides.

The JSON result includes `status`, `passed`, `attested: false` and `checks` in claim order. Each check includes `id`, `expected`, `status` and, when present, `actual`. Replaying an editable bundle recomputes equality and ignores any saved verdict. Anyone who can change both sides can manufacture agreement.

## Independent evidence

The proposed deployment uses separate GitHub Apps. The platform.do App prepares a preview using the dotdo runtime. The external api.qa App binds the candidate commit to the exact preview and an independently approved profile digest, gathers its own evidence and owns the required check. Its credentials and approval policy stay outside the candidate’s control.

The local listings pilot compares synthetic HTTP and MCP snapshots and includes a stale-price control. It supplies no deployment attestation, guarantee about future retries or formal proof. The open comparison code can run anywhere. Independent assurance depends on who controls the baseline, observation and decision.
