# autonomous-startups

**The abstract self-running startup.** This is the capstone conceptual primitive: it defines what an autonomous startup *is* by **composing conceptual primitives** — `CANONICAL_FIVE` by default (the commercial model, its paid delivery, what it sells, what it wields, and who performs the work) — and walks a construct through **lifecycle@1**, a versioned stategraph whose every mutating edge is gated by `@org.ai/authority`.

It is a **definition kit**: a primitive registry, a `compose(primitives)` blueprint with `defineStartup(spec)` as sugar over it, the authority-gated lifecycle@1 edges, and validation. Pure domain — no HTTP, no database, no platform coupling. The only runtime dependency is `@org.ai/types`, whose `Startup` schema noun it *consumes* rather than redefines.

> **v2 (ADR 0001 amendment 3).** Composition is now open: `compose(primitives)` over a registry-resolved profile (`CANONICAL_FIVE` is the default), and the lifecycle is a versioned **stategraph** with `advance` / `revert` / `pivot` / `dissolve` / `rename` edges and a `live` predicate — replacing the old linear, forward-only walk. A composable `demand` register (problems / markets) is reserved as a type-level slot.

## What an autonomous startup is

An autonomous startup is a **composition of primitives** plus a lifecycle. The default profile — `CANONICAL_FIVE` — binds five supply-side registers, each answering one question:

| Register | Question | Primitive |
|---|---|---|
| `business` | What is the commercial model? | [`business-as-code`](../business-as-code) |
| `offers` | How does paid value cross the boundary? | [`services-as-software`](../services-as-software) |
| `products` | What does it sell? | [`digital-products`](../digital-products) |
| `tools` | What does it wield? | [`digital-tools`](../digital-tools) |
| `workforce` | Who performs the work? | [`digital-workers`](../digital-workers) (`agent` \| `human`) |

The workforce is the [`digital-workers`](../digital-workers) interface over both autonomous agents and humans, so a startup composes its labor uniformly regardless of who performs each unit of work.

### Verifying a startup's offers

`bindStartupOperations(startup, model, binding)` takes a reviewed operating model
from `business-as-code` and snapshots the startup, tenant, environment, release,
playbook revision and offer terms. Map every offer ID to a unique service name in
the startup's register. Live verification requires a valid sellable or running
startup. The host supplies trusted identifiers and retains authority over launch.
See [the support example](../../verification/business/README.md) for a shared
capability with two different prices.

### The startup definition format (experimental)

`autonomous-startups/definition` reads a startup written as one YAML or JSON file. `parseDefinition` returns the
definition or every problem, `checkChange` compares it with the published one, `takenAway` names what a release takes
away from buyers, and `digest` gives a SHA-256 that does not depend on the order of fields. The command checks a file,
and prints its digest if it is valid:

```bash
npx -p autonomous-startups check-startup startup.yaml --previous published.yaml
```

The format is experimental. It has not yet been shown to fit real startups, and it may change until then, also in ways
that make existing files invalid.

The file is data and holds no secrets. Every field is required unless marked optional, and an unknown field is an error.

| Part | Says | Checked by |
| --- | --- | --- |
| `$context`, `$type`, `format` | Always `https://schema.org.ai`, `Startup` and `1`. | `autonomous-startups` |
| `$id`, `name`, `description`, `host` | Which startup this is. `$id` never changes. `name` and `host` can. | `autonomous-startups` |
| `business` | `customer`, whom it serves, and `seller`, an id. Optional: `support`, an email or https address, and `refunds`, one sentence. | `autonomous-startups` |
| `types` | The records, in a small part of GraphDL | `@graphdl/core/definition` |
| `product` | `name`, `version`, `release`, a source for each type, operations and cases | `digital-products/definition` |
| `claim`, `free` | `claim.within`: how long a key works that no person has claimed. `free`, optional: what each identity can use without paying. | `autonomous-startups` |
| `offers` | What is sold, at which price, up to which ceiling | `business-as-code/offer` |

A type with its source, two operations and the cases of one of them:

```yaml
types:
  Thing: { id: string, label: string, note: string? }
product:
  sources:
    Thing:
      dataset: https://example.com/things
      key: [id]
      indexes: [label]
      refresh: 1 day
      credit: Example
      limits: None known.
  operations:
    Thing.get(id): { returns: Thing, description: One thing., access: key }
    Thing.find(label): { returns: 'Thing[]', description: Things with this label., access: key, limit: 10 }
  cases:
    Thing.get:
      hit: { with: { id: a }, expect: { label: First } }
      miss: { with: { id: none } }
```

An offer that covers both:

```yaml
offers:
  basic:
    revision: 1
    terms: 100 uses each month.
    covers: [Thing.get, Thing.find]
    includes: 100
    price: { currency: USD, amount: 900 }
    every: month
    over: { amount: 100, for: 20 }
    ceiling: { currency: USD, amount: 1250 }
```

#### What the validator checks

- **Text.** At most 64,000 characters, without YAML anchors, aliases, tags, directives or repeated keys. Text fields are
  one line, without control characters or marks that turn the direction of text. `$id` has at most 256 characters and no
  `?`, `#`, `@` or `\`. The startup's `description` has at least 21 characters.
- **Names.** Fields, verbs, steps and offers are written like `thingLabel`, without underscores, and types like
  `OtherThing`. An offer's name has at most 64 characters. Two types cannot differ only in capitals.
- **Durations** are whole minutes, hours or days: `1 day`, `24 hours`. `claim.within` is at most 30 days.
- **Types.** A field is `string`, `int`, `number`, `boolean`, `date`, `datetime` or `url`, with `?` if it can be absent.
  Everything else that GraphDL has is reserved. A `date` is a real day, `2026-01-31`. A `datetime` is UTC,
  `2026-01-31T09:30:00Z`, with optional fractions of a second.
- **Sources.** A source has either `dataset`, an address, or `code`, a file. With `dataset`, `key`, `indexes`, `refresh`,
  `credit` and `limits` are required, and every field of the type is a `string`, `date`, `datetime` or `url`. With
  `code`, only `key` and `digest` are required. `refresh` is how often the data is meant to be renewed, `credit` is who to
  name as the source, and `limits` is what the data does not show.
- **Operations.** An input is a `string` or `date` field of the type it is on, and `?` marks an optional one. `cursor`,
  `scope` and `spend` are reserved. A result is a declared type, `T` or `T[]`. `get` takes the whole source key and
  returns one record. `find` takes at least one input, all of them indexed, matches them exactly, and returns a page of at
  most `limit`, which is 50 or less. Any other verb must list `steps`.
- **Code.** Operations on a type whose source is `code` can have any verb, take any `string` or `date` fields and need no
  `steps`. `limit` is required when they return a list. `code` is a `.mjs` or `.js` file in the folder of the definition
  or below, such as `./code.mjs`, and `digest` is `sha256:` and the hash of that file. The command reads the file and
  never runs it. It must be self-contained, so that the digest covers all of it: the word `import`, `require(` and
  `export ... from` are refused, also in comments. So is the word `from` directly before a quote, as in `'copied from'`.
  Code that is built at run time cannot be seen this way. Whoever runs a `code` file defines what it receives and returns.
- **Steps.** `steps` is an ordered list of `{ id, use, with }`. `with` maps an input to `input.<name>` or
  `<earlier step id>.<field>` of the same type. A step that returns a list has no fields to use. Operations cannot use
  each other in a circle. The result is the last step's. An optional input cannot feed a required one; an optional field
  can.
- **Access.** `anyone` needs nothing, `key` needs a key, and `account` needs a key whose identity a person has claimed. An
  operation cannot have looser access than one that its steps use. An offer cannot cover an `anyone` operation. Every
  other operation needs `free` or an offer that covers it.
- **Cases.** Each operation has a `hit` and a `miss`. Values have their declared types, and an input is never empty.
  `expect` is a subset: other fields may differ. It names at least one field, and never `null`. For a page, each listed
  row must be on it.
- **Free.** `uses`, at least 1, per `hour`, `day`, `month` or `once`. A use is one call that returns a result.
- **Money** is a whole number of the currency's minor units, at least 1, taxes included. All offers use one currency.
  `offers` can be empty: `{}`.
- **`terms`** describes the offer. If it disagrees with the fields, the fields win.
- **`every`** is `once`, for one purchase that ends after `expires`, or `month`, for a purchase that renews each month with
  fresh uses and a fresh ceiling. `expires` is required for `once` and not allowed for `month`.
- **`over`** is optional: `amount` is the price of each further bundle of `for` uses that is started after `includes`.
- **`ceiling`** is the most that one purchase can cost, for each period. Without `over` it equals the price. With `over`,
  it allows at least one further bundle. In the example above three bundles fit, so there are 160 uses for at most 1200.
- **`ended`** is optional, and only `true`: the offer is not sold to anyone new, and its buyers keep it. All other rules
  still apply to it, and it still covers its operations.

#### What a change needs

`checkChange(previous, next)` refuses another `$id`, and checks three numbers of at most 1,000,000:

- **`release`** rises with every change.
- **`version`** rises when a change can break a caller: it removes an operation, removes or changes a field, removes an
  input or requires a new one, changes a result or tightens access. It never goes down.
- **`revision`** of an offer rises when its promise changes: a field of the offer, `business.seller`, `business.refunds`,
  or for an operation it covers the steps, source, result, inputs, access or `limit`, also of the operations that its
  steps use. New fields, new optional inputs, indexes, `credit`, descriptions, the order of `covers`, `ended`,
  `business.support`, `free` and `claim.within` are no part of it. `168 hours` equals `7 days`. A higher revision is
  allowed without a change, and a new offer can start at any. It never goes down.

`takenAway(previous, next, covered)` names each covered operation that `next` removes, and each from which it removes a
returned field, changes its type or makes it optional; requires a new input, removes one or changes its type; tightens
access; or lowers `limit`. A change of source, code or steps is not one. Without `covered`, it looks at what the offers in
`previous` cover.

#### How the format may grow

Once the format is no longer experimental, existing files stay valid and keep their meaning. New fields are then
optional, and leaving one out means what it meant before. What is refused may be allowed later: a new value of a field, a
higher limit, or what is reserved. Reserved are the source `live`, for a proxy to another API, the access `internal`, for
an operation that is used only as a step, other field types, and the input names `cursor`, `scope` and `spend`. A change
that makes an existing file invalid, or gives it another meaning, is then format 2.

### Running a franchise

The optional `autonomous-startups/franchise` entry point composes
`business-as-code/franchise` and `business-as-code/finance` with a host-owned
journal. Use `openOrganization(sqliteJournal(ctx.storage.sql), owner, host)` in
a SQLite-backed Durable Object. The host authorizes startup launch and external
effects. A role can change occupants while accepted terms, knowledge, evidence
and balances survive. See the [runnable desk and trust assumptions](../../verification/franchise/README.md).

### Composing a profile

`compose(primitives)` builds a **blueprint** over a *profile* — an ordered set of primitives drawn from the `PRIMITIVE_REGISTRY`. `CANONICAL_FIVE` is the registry-resolved default, so `compose()` is the canonical startup and `defineStartup(spec)` is exactly `compose().define(spec)`. A custom profile changes which slots are bound — for example, adding the composable **`demand`** register:

```typescript
import { compose, resolveProfile, CANONICAL_FIVE_IDS } from 'autonomous-startups'

const withDemand = resolveProfile([...CANONICAL_FIVE_IDS, 'demand'])
const startup = compose(withDemand).define({ name: 'Inbox Zero', business, demand })
// startup.composition.demand is bound; under the default CANONICAL_FIVE profile it is not.
```

The **demand register** (`problems` / `markets`) is a *type-level placeholder* — the composable counterpart to the five supply primitives, reserved for when `problems.org.ai` and a markets register are ratified. It carries no implementation yet (ADR 0001 fixation gate).

```mermaid
graph TD
  AS["autonomous-startups<br/>(the capstone)"]
  BAC["business-as-code<br/>· the commercial model"]
  SAS["services-as-software<br/>· paid delivery / offers"]
  DP["digital-products<br/>· what it sells"]
  DT["digital-tools<br/>· what it wields"]
  DW["digital-workers<br/>· who performs (agent | human)"]
  AUTH["@org.ai/authority<br/>· gates every transition"]
  TYPES["@org.ai/types<br/>· the Startup schema noun"]

  AS --> BAC
  AS --> SAS
  AS --> DP
  AS --> DT
  AS --> DW
  AS -. "demand slot (placeholder)" .-> DEMAND["demand<br/>· problems / markets"]
  AS -. "type-level gate" .-> AUTH
  AS -. "projects onto" .-> TYPES
```

## lifecycle@1 — the stategraph

A startup is walked through **lifecycle@1**, an explicit, versioned stategraph. Six states — five live (`idea → named → sited → sellable → running`) plus the terminal `dissolved` — connected by **five edge kinds**, each drawing on a distinct competence domain from `@org.ai/authority`:

```mermaid
graph LR
  idea -->|advance · growth| named
  named -->|advance · product| sited
  sited -->|advance · money| sellable
  sellable -->|advance · delivery| running
  running -.->|revert · delivery| sellable
  sellable -.->|revert · money| sited
  running ==>|pivot · growth<br/>+ lineage| idea
  running -->|dissolve · legal| dissolved
  named -->|rename · schema<br/>self| named
```

| Edge | Shape | Domain | Notes |
|---|---|---|---|
| `advance` | forward one step | growth → product → money → delivery | the build spine; illegal out of `running`/`dissolved` |
| `revert` | back one step | same domain as the forward edge it undoes | illegal out of `idea`/`dissolved` |
| `pivot` | any formed live state → `idea` | growth | **re-idea-with-lineage** — keeps the `$id`, appends a `LineageEntry` |
| `dissolve` | any live state → `dissolved` | legal | terminal; the projected noun keeps its last stage |
| `rename` | any live state → itself | schema | **name is leased, identity owned** — the `$id` does not change |

A **`live` predicate** — `isLive(state)` — is `true` for every state but `dissolved`. The whole graph is inspectable at runtime as `STATEGRAPH` (with `edgesFrom`, `edgeFor`, `canTransition`), and the version is explicit (`LIFECYCLE_VERSION === 1`) so a future `lifecycle@2` is a versioned migration rather than a silent reshape.

Every edge function is gated by `@org.ai/authority` **at the type level**: the caller must present an unforgeable `Passed` token whose competence domain is exactly that edge's domain and whose principal is exactly the startup's tenant. A wrong-domain token, a token minted for another tenant, or an edge from an illegal source state (e.g. `advance` out of `running`, `pivot` out of `idea`, any edge out of `dissolved`) is a **compile error** — not a runtime check. The token is a compile-time proof; nothing about it is inspected at runtime, so the capstone carries no authority machinery.

This lifecycle is distinct from the maturity `stage` on the `Startup` data noun (`idea | validating | building | scaling | established`), which each construct projects onto.

## Position in the G1–G5 ladder

`autonomous-startups` defines the **G3 abstraction** — the abstract artifact — in the platform's layering:

- **G1 — seed:** public standards (NAICS, O*NET, UNSPSC, …) at `standards.org.ai`.
- **G2 — canon:** the `.org.ai` properties canonicalize the graph; **`startups.org.ai`** is this primitive's canon.
- **G3 — abstract:** this primitive defines what a startup *is*; the builders (`startup-builder`) build the abstract artifact.
- **G4 — branded:** a brand and a priced offer mint the concrete startup, homed on a commercial property.
- **G5 — tenant:** a live, running startup is a tenant instance operated on **`startups.studio`**, behind the authority membrane.

> Standards seed the graph → the `.org.ai` properties canonicalize it → this primitive defines and the builders build the abstract artifact → a brand + offer mint the startup → tenants run it.

## Usage

Compose a startup, validate it, and walk it through lifecycle@1 under authority.

```typescript
import { defineStartup, advance, pivot, dissolve, rename, validateStartup } from 'autonomous-startups'
import { tenant } from '@org.ai/authority'

// defineStartup(spec) is sugar over compose().define(spec) — the CANONICAL_FIVE profile.
const inboxZero = defineStartup({
  name: 'Inbox Zero',
  description: 'An autonomous startup that triages a team’s inbox to empty, every day.',
  industry: 'Productivity',
  principal: tenant('inbox-zero'),

  business,   // business-as-code:        the commercial model
  offers,     // services-as-software:    "Managed inbox triage" delivered as software
  products,   // digital-products:        the "Inbox Zero" API and dashboard
  tools,      // digital-tools:           the mail, calendar, and search tools it wields
  workforce,  // digital-workers:         a triage agent + a human escalation reviewer
})

// Readiness is validation, not exceptions — issues come back typed.
const { valid, issues } = validateStartup(inboxZero)
// issues: e.g. { code: 'workforce.empty', severity: 'warning', path: 'composition.workforce', ... }

// Walk the construct along lifecycle@1. Each edge demands the authority token for that exact
// edge's domain; the type system rejects a wrong-domain, wrong-tenant, or illegal-source edge
// at compile time.
const named = advance(inboxZero, growthPass)    // idea → named    (advance, draws on 'growth')
const sited = advance(named, productPass)        // named → sited   (advance, 'product')

const rebranded = rename(sited, 'InboxZero', schemaPass)  // self-edge, keeps state + $id ('schema')
const relaunch = pivot(sited, growthPass)         // sited → idea, re-idea-with-lineage ('growth')
const wound = dissolve(sited, legalPass)          // sited → dissolved, terminal ('legal')

// The construct projects onto the canonical schema.org.ai/Startup noun for free.
sited.startup // { $type: 'https://schema.org.ai/Startup', name: 'Inbox Zero', stage: 'building', ... }
```

In production the `Passed` tokens are minted by an `@org.ai/authority` gate; they cannot be constructed by hand, which is what makes each edge genuinely gated.

## Surface

- **Composition:** `compose(primitives?)` → `StartupBlueprint`; `defineStartup(spec)` → `AutonomousStartup<'idea'>` (sugar over `compose().define`); `PRIMITIVE_REGISTRY`, `CANONICAL_FIVE`, `CANONICAL_FIVE_IDS`, `resolveProfile`, `profileHas`.
- **lifecycle@1 edges:** `advance` / `revert` / `pivot` / `dissolve` / `rename` — the authority-gated, type-safe walk; `toStartupNoun(startup)` → `StartupType`.
- **Stategraph:** `LIFECYCLE_VERSION`, `LIFECYCLE_STATES`, `LIVE_STATES`, `TERMINAL_STATES`, `EDGE_KINDS`, `STATEGRAPH`, `NEXT_STATE`, `TRANSITION_DOMAIN`, `isLive`, `edgesFrom`, `edgeFor`, `canTransition`, `legalNextStates`.
- **Validation:** `validateStartup(startup)` → `{ valid, issues }` — returns typed issues, never throws.
- **Types:** `Primitive`, `Profile`, `PrimitiveId`, `SlotName`, `Cardinality`, `StartupBlueprint`, `StartupSpec`, `AutonomousStartup`, `StartupComposition`, `LineageEntry`, `DemandRegister`, `Problem`, `Market`, `LifecycleState`, `LiveState`, `EdgeKind`, `LifecycleEdge`, `NextOf`, `PrevOf`, `AdvanceableState`, `RevertableState`, `PivotableState`, `AdvanceDomainOf`, `RevertDomainOf`, `ValidationResult`, `ValidationIssue`.

## License

MIT
