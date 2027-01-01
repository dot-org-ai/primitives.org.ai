# Startup definition, format 1 (draft)

One file describes one startup. It is data: YAML or the same value as JSON. It names no runtime, database or
payment provider, and it holds no secrets. Every field below is required unless marked optional, and an unknown
field is an error.

Start with [legal-entities.yaml](legal-entities.yaml). `check-startup FILE [--previous FILE]` lists every problem, and
prints the digest of a valid file. In code, use `autonomous-startups/definition`.

| Part | Says | Owner |
| --- | --- | --- |
| `$id`, `name`, `description`, `host`, `claim`, `free` | Which startup this is and how a stranger enters. `$id` never changes. `name` and `host` can. | `autonomous-startups` |
| `business` | Who it serves. `seller` is an id that the host resolves to a legal seller. | `business-as-code` |
| `types`, and the form `Type.verb(field)` | The records, as GraphDL fields, and the operation signatures | `@graphdl/core` |
| `product` | Version, release, source per type, operations, cases | `digital-products` |
| `offers` | What is sold, at which price, up to which ceiling | `business-as-code` |

## Rules of the format

- **Text.** At most 64,000 characters, without YAML anchors, aliases, tags, directives or repeated keys. Names of fields,
  verbs, steps and offers are written like `legalName`, and types like `LegalEntity`. A duration is a whole number of
  minutes, hours or days: `1 day`, `24 hours`.
- **Operations.** An input is a field of the type it is on, and has its type. A result is a declared type, `T` or
  `T[]`. `get` takes the whole source key and returns one record. `find` takes indexed fields, matches
  them exactly and returns a page of at most `limit`; paging adds a `cursor`. `?` marks an optional input. Any other
  verb must list `steps`.
- **Steps.** `steps` is an ordered list of `{ id, use, with }`. `with` maps an input to `input.<name>` or
  `<earlier step id>.<field>`, so a step that needs a later one is an error. A step that returns a list has
  no fields to use. Operations cannot use each other in a circle. The result is the last step's.
- **Access.** `anyone` needs nothing. `key` needs a key, which an agent can get by registering itself. `account`
  needs a key whose identity a person has claimed; a claim that is still pending does not count. An offer cannot cover
  an `anyone` operation.
- **Claim.** `claim.within` is how long an unclaimed key works, not how long a person has to claim it.
- **Free.** Each identity gets `uses` per `per` (`hour`, `day`, `month` or `once`) across all operations except `anyone`
  ones, before any offer is spent. It is an allowance, not a cost limit: someone can register again.
- **Money** is a whole number of the currency's minor units. A price below one cent is written as a larger bundle.
- **Ceiling** is the most one purchase can cost its buyer, for each `every` period. It cannot be below `price`. With
  `over`, which is optional (`{ amount, for }`: this much for each further `for` uses), calls stop when the ceiling is
  reached. Without it they stop when `includes` is used. `price` and `ceiling` have the same currency.
- **Every** is `once` or `month`. `expires` is required for `once` and not allowed for `month`.
- **Revision.** Any change to what an offer promises needs the next `revision`. Existing buyers keep the revision they
  bought. The promise is every field of the offer, and for each operation it covers: the steps, source, result, access
  and `limit`, also of the operations that its steps use. New fields, new optional inputs and new descriptions change
  no promise.
- **Release and version.** `release` rises with every published change. `version` rises when a change can break a
  caller: it removes an operation, removes or changes a field, removes an input or requires a new one, changes a result
  or tightens access.
- **Cases.** Each operation has a `hit` and a `miss`. `expect` is a subset: other fields may differ. For a page, each
  listed row must be on it. Inputs and expected fields have their declared types.

## What a host must do

The file cannot show these rules, and the validator does not check them. Those marked * are agreed, but not yet
supported by id.org.ai.

- **Uses.** A call that returns a result is one use. A miss, an empty page, a refusal, an error and a retry are none.
  Calls to an `anyone` operation never spend `free` or an offer. The host applies its own abuse limit to them, and
  limits registrations.
- **Retry.** A call is a retry only if it repeats an idempotency key from the same identity with the same operation and
  input. It returns the original result and uses nothing. The same idempotency key with a different operation or input
  is refused. Two calls without one are two uses. An idempotency key is remembered for at least 24 hours.
- **Periods.** `free` counts by UTC calendar hour, day or month; `once` is for the life of the identity. An offer's
  `month` runs from the time of purchase to the same day and time in the next month, UTC, or that month's last day if it
  is shorter, always counted from the original purchase day. `expires` also runs from the time of purchase.
- **Unclaimed keys.** An unclaimed key that has bought nothing stops after `claim.within`. A purchase keeps it working
  until what it bought expires, if that is later.*
- **Identity.** Purchases, free use and use counts belong to the identity, not the key. They carry over to a key issued
  after a claim, and claiming resets nothing.*
- **Owner.** A claim makes the person's identity B the owner of the agent's identity A, which keeps its id for good.
  Verification of A's key then returns `id: A`, `level: account` and `owner: B`. Before a claim `owner` is absent.* If the
  person has no identity yet, the claim creates one, so `account` always has an owner. Purchases and counts stay on A
  and are never merged or moved. Never match identities by email.

A host must pass this example: `legal-entities.yaml` has `claim.within: 24 hours`. An agent registers at 10:00, buys
`lookups` at 11:00 and is never claimed. At 10:01 the next day its key still works, and its paid calls remain. An agent
that registered at the same time and bought nothing is refused.

A host fails if, after the claim, verification of A's key returns B as the id, so that A's remaining paid calls disappear.

## What may still change

`host`, `name`, prices and allowances in the example are placeholders. Under review: what agents may do to operate a startup (`operate`),
search other than exact match, and a handler for startups with their own code. Everything else should stay unless a lane shows it does not fit.
