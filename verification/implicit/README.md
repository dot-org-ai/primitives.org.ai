# One definition, inspectable obligations

A company can ask for a verified email without copying the rules for email
verification into every field. This experiment starts with [three lines of
intent](./example.json) in a compact definition.

```yaml
Company:
  email: VerifiedEmailAddress
  enrich(domain): Company
Entitlement:
  grant(payment): Entitlement
```

## Try it

Run from the repository root with Node 22.15+ and pnpm 9. The examples use
Node's experimental SQLite module, temporary files and synthetic inputs.

```sh
pnpm install --frozen-lockfile
pnpm --filter @graphdl/core build
pnpm verify:implicit

node verification/implicit/cli.mjs expand
node verification/implicit/cli.mjs graph
node verification/implicit/cli.mjs feature
node verification/implicit/cli.mjs plan
```

`expand` shows every effective rule, where it came from, result fields,
conflicts, obligations and the revision. `feature` renders four scenarios.
`plan` includes the expanded contract, typed assertions, generated vocabulary,
Gherkin and bound Digital Specs steps. Supply a YAML or JSON file as the
second argument, or use `-` to read standard input.

### Inspect, edit and reset

```sh
node verification/implicit/cli.mjs expand |
  node verification/implicit/cli.mjs edit - Company.email maxAge 7d
```

Only the edited field grows. It still inherits the format, deliverability and
provider.

```yaml
Company:
  email:
    type: VerifiedEmailAddress
    with:
      maxAge: 7d
  enrich(domain): Company
Entitlement:
  grant(payment): Entitlement
```

```sh
node verification/implicit/cli.mjs edit verification/implicit/example.json Company.email maxAge 7d |
  node verification/implicit/cli.mjs reset - Company.email maxAge

node verification/implicit/cli.mjs expand |
  node verification/implicit/cli.mjs collapse -
```

Both commands return the original compact definition. Round trips preserve
the data, including explicit choices. YAML comments and formatting are lost.
The CLI checks a supplied expansion against its compact source and the
current catalog. After a catalog change, re-expand the compact source.

| Action | What the next resolution does |
| --- | --- |
| Inspect or collapse | Keeps inheritance live. A later change from 30 to 14 days flows through. |
| Explicitly set `30d` today | Records a local choice even though the value matches. A future 14-day parent creates a conflict. |
| Set `7d` | Preserves the 30-day guarantee and tightens both email checks. |
| Set `90d` | Shows the conflict in `expand`. Compilation refuses to claim `VerifiedEmailAddress`. |
| Reset `maxAge` | Follows the current parent again. |
| Set `Company.enrich` provider to `index` | Changes the selected implementation and revision. The promised results and steps stay the same. |

A looser definition can have its own name and an appropriate base. For example,
derive a 90-day type from `EmailAddress` and specify its own evidence rules.
The [composition tests](./contract.test.mjs) also show how to name a reusable
seven-day refinement.

## What the definitions mean

[The catalog](./catalog.json) is the explicit source of the reusable rules.
The author selects them by name. The host never infers deliverability from an
English word.

| Use | Effective contract | Local demonstration |
| --- | --- | --- |
| `Company.email` | `string` → `EmailAddress` → `VerifiedEmailAddress`. Require email format and positive, sourced evidence for this address within 30 days. | [Check the evidence](./data.mjs) at the boundary and distinguish stale, missing, conflicting and negative results. |
| `Company.enrich` | A valid domain needs no account. A successful response matches that domain, has a source at most 90 days old and meets the field's separate email rules. | [Normalize two provider shapes](./data.mjs). Retain the selected source, observation day and email evidence. Never silently fall back to another provider. |
| `Entitlement.grant` | For an authorized caller in the same tenant with a settled payment, create or reuse one grant per tenant and payment. Deny other requests without changing the ledger. | [Run a SQLite transaction](./grant.mjs) using the [decision table](./grant-table.json). [Exit the process](./grant.test.mjs) before commit or after commit before the reply, then retry. |

The two clocks use whole UTC day numbers and inclusive limits. The email
syntax check is illustrative. Evidence, current time, payment facts and
authority are fixture inputs. No live provider, identity service or payment
processor participates.

### Where each responsibility lives

1. [The resolver](./contract.mjs) reads GraphDL field types and applies this
   example's catalog. It records local intent, defaults, caller requirements,
   provider guards and guarantees separately. It checks inherited promises
   and rejects extra caller requirements. The revision covers the source,
   the complete catalog digest, effective uses, conflicts and typed obligations.
2. [The compiler](./compile.mjs) builds a structured Feature and passes it to
   `digital-specs` and GraphDL's behavior binder. The 17 assertions include the
   email rules at both uses and a distinct denial scenario. Typed values stay
   in the contract even where a bound Gherkin step carries text.
3. [The host](./run.mjs) recompiles one request, checks the expected revision
   and runs only the supported examples. A separate verifier supplies
   expectations, observes results and reads persisted state independently.

## Which names are relationships?

The author supplies one [catalog](./catalog.json). The host separates operation
signatures from data fields, parses all Nouns together and calls
[`bindScalarTypes`](../../packages/graphdl/src/scalar-types.ts). Try this
mixed graph.

```sh
node verification/implicit/cli.mjs graph - <<'YAML'
Company:
  email: VerifiedEmailAddress
  owner: Person
  enrich(domain): Company
Person:
  name: string
YAML
```

There is one edge, from `Company.owner` to `Person`. The email field has
`type: string` and `scalarType: VerifiedEmailAddress`. The operation is
compiled separately. The data graph has no edge back to `Company`.
A name declared as both a scalar and a Noun is ambiguous and fails.

This is an opt-in language experiment. `Graph(input)` keeps its current
meaning. The [scalar binding API](../../packages/graphdl/README.md#named-scalar-types)
handles representation. The contract layer owns rule inheritance, overrides
and checks. The example hosts support the three reviewed fixtures. Being
able to describe a new field gives it no runtime adapter or verification result.

## Run the grant transaction in Lean

The original Node implementation stays the default. The opt-in transaction
uses [a Lean program](./transaction/Program.lean) to choose the statements,
parameters, branch after the read, commit point and JSON result. A small
[Node host](./transaction/host.mjs) passes commands to SQLite. Both use the
same table, grant keys and schema. To switch back, omit `--transaction`.
The fixture needs no state migration.

Use Node 22.16+ with [SQLite transaction state](https://nodejs.org/api/sqlite.html#databaseistransaction)
and Lean 4.24.0. Set `LEAN` to an absolute executable path if needed.

```sh
pnpm verify:transaction
```

The [driver tests](./transaction/host.test.mjs) exercise pre-commit and
post-commit exits, retries, isolation, and a real statement failure with
rollback. The host uses a private test connection. Failure to launch Lean
stops the selected path.

The [api.qa companion](https://github.com/dot-do/api.qa/tree/codex/implicit-refinement/examples/implicit)
checks both implementations with the same 49 local observations. Its
`--transaction` mode proves the running program's pure command and reply
logic against an independent model of the allowed SQL statements. The Lean
I/O loop, Node bridge, SQLite behavior and deployment still require trust
or separate evidence.
