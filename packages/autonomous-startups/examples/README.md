# Startup definition, format 1 (draft)

One file describes one startup. It is data: YAML or the same value as JSON. It names no runtime, database or
payment provider, and it holds no secrets. Every field below is required unless marked optional, and an unknown
field is an error.

Start with [legal-entities.yaml](legal-entities.yaml).

| Part | Says | Owner |
| --- | --- | --- |
| `$id`, `name`, `description`, `host`, `claim`, `free` | Which startup this is and how a stranger enters. `$id` never changes. `name` and `host` can. | `autonomous-startups` |
| `business` | Who it serves. `seller` is an id that the host resolves to a legal seller. | `business-as-code` |
| `types`, and the form `Type.verb(field)` | The records, as GraphDL fields, and the operation signatures | `@graphdl/core` |
| `product` | Version, release, source per type, operations, cases | `digital-products` |
| `offers` | What is sold, at which price, up to which ceiling | `business-as-code` |

## Rules a reader needs

- **Operations.** `get` takes the whole source key and returns one record. `find` takes indexed fields, matches
  them exactly and returns a page of at most `limit`; paging adds a `cursor`. `?` marks an optional input. Any other verb must list `steps`.
- **Steps.** `steps` is an ordered list of `{ id, use, with }`. `with` maps an input to `input.<name>` or
  `<earlier step id>.<field>`, so a step that needs a later one is an error. The result is the last step's.
- **Access.** `anyone` needs nothing. `key` needs a key, which an agent can get by registering itself. `account`
  needs a key that a person has claimed.
- **Claim.** An unclaimed key stops working after `claim.within`.
- **Uses.** A call that returns a result is one use. A miss, an empty page, a refusal, an error and a retry of the same request are none.
- **Free.** Each key gets `uses` per `per` (`hour`, `day`, `month` or `once`) across all operations, before any offer is spent.
- **Money** is a whole number of the currency's minor units. A price below one cent is written as a larger bundle.
- **Ceiling** is the most one purchase can cost its buyer, for each `every` period. It cannot be below `price`. With `over`, which is
  optional (`{ amount, for }`: this much for each further `for` uses), calls stop when the ceiling is reached. Without it they stop when `includes` is used.
- **Every** is `once` or `month`. `expires` is required for `once` and not allowed for `month`.
- **Revision.** Any change to what an offer promises needs the next `revision`. Existing buyers keep the revision they bought.
  `release` rises with every published change. `version` rises when a change can break a caller.
- **Cases.** Each operation has a `hit` and a `miss`. `expect` is a subset: other fields may differ. For a page, each listed row must be on it.

## What may still change

`host`, `name`, prices and allowances in the example are placeholders. Under review: what agents may do to operate a startup (`operate`),
search other than exact match, and a handler for startups with their own code. Everything else should stay unless a lane shows it does not fit.
