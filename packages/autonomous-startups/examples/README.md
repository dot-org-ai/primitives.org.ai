# Startup definition, format 1

One file describes one startup. It is data: YAML or the same value as JSON. It names no runtime, database or
payment provider, and it holds no secrets. Every field below is required unless marked optional, and an unknown
field is an error.

Start with [legal-entities.yaml](legal-entities.yaml). `check-startup FILE [--previous FILE]` lists every problem, and
prints the digest of a valid file. It also checks each `code` file, without running it, and names its right `digest`. In
code, use `autonomous-startups/definition`.

| Part | Says | Owner |
| --- | --- | --- |
| `$id`, `name`, `description`, `host`, `claim`, `free` | Which startup this is and how a stranger enters. `$id` never changes. `name` and `host` can. | `autonomous-startups` |
| `business` | Who it serves. `seller` is an id that the host resolves to a legal seller. Optional: `support`, an email or https address, and `refunds`, one sentence. | `business-as-code` |
| `types`, and the form `Type.verb(field)` | The records, a small part of GraphDL, and the operation signatures | `@graphdl/core` |
| `product` | Version, release, source per type, operations, cases | `digital-products` |
| `offers` | What is sold, at which price, up to which ceiling | `business-as-code` |

## Rules of the format

The validator enforces these.

- **Text.** At most 64,000 characters, without YAML anchors, aliases, tags, directives or repeated keys. Text fields are
  one line, without control characters or marks that turn the direction of text. `$id` has at most 256 characters and no `?`,
  `#`, `@` or `\`. The startup's `description` has at least 21 characters.
- **Names.** Fields, verbs, steps and offers are written like `legalName`, without underscores, and types like
  `LegalEntity`. An offer's name has at most 64 characters. Two types cannot differ only in capitals.
- **Durations** are whole minutes, hours or days: `1 day`, `24 hours`. `claim.within` is at most 30 days.
- **Types.** A field is `string`, `int`, `number`, `boolean`, `date`, `datetime` or `url`, with `?` if it can be absent.
  Everything else that GraphDL has is reserved. A `date` is a real day, `2026-01-31`. A `datetime` is UTC,
  `2026-01-31T09:30:00Z`, with optional fractions of a second.
- **Sources.** A source has either `dataset` or `code`. With `dataset`, `key`, `indexes`, `refresh`, `credit` and `limits`
  are required, and every field of the type is a `string`, `date`, `datetime` or `url`. With `code`, only `key` and
  `digest` are required.
- **Operations.** An input is a `string` or `date` field of the type it is on, and `?` marks an optional one. `cursor`,
  `scope` and `spend` are reserved. A result is a declared type, `T` or `T[]`. `get` takes the whole source key and returns
  one record. `find` takes at least one input, all of them indexed, and returns a page of at most `limit`, which is 50 or
  less. Any other verb must list `steps`.
- **Code.** Operations on a type whose source is `code` can have any verb, take any `string` or `date` fields and need
  no `steps`. `limit` is required when they return a list. `code` is a `.mjs` or `.js` file in the folder of the
  definition or below, such as `./check.mjs`, and `digest` is `sha256:` and the hash of that file. The file must be
  self-contained, so that the digest covers all of it: the word `import`, `require(` and `export ... from` are refused,
  also in comments. So is the word `from` directly before a quote, as in `'copied from'`.
- **Steps.** `steps` is an ordered list of `{ id, use, with }`. `with` maps an input to `input.<name>` or
  `<earlier step id>.<field>` of the same type. A step that returns a list has no fields to use. Operations cannot use each
  other in a circle. The result is the last step's. An optional input cannot feed a required one; an optional field can.
- **Access.** `anyone` needs nothing. `key` needs a key, which an agent can get by registering itself. `account` needs a
  key whose identity a person has claimed; a claim that is still pending does not count. An operation cannot have looser
  access than one that its steps use. An offer cannot cover an `anyone` operation. Every other operation needs `free` or an
  offer that covers it.
- **Free** is optional: `uses`, at least 1, per `hour`, `day`, `month` or `once`.
- **Money** is a whole number of the currency's minor units, at least 1. All offers use one currency. `offers` can be
  empty: `{}`.
- **Ceiling.** Without `over` it equals the price. With `over`, it allows at least one further bundle.
- **Ended** is optional, and only `true`. All other rules still apply to an ended offer, and it still covers its operations.
- **Every** is `once` or `month`. `expires` is required for `once` and not allowed for `month`.
- **Cases.** Each operation has a `hit` and a `miss`. Values have their declared types, and an input is never empty.
  `expect` is a subset: other fields may differ. It names at least one field, and never `null`. For a page, each listed
  row must be on it.

A change to a published file has rules too:

- **Release and version.** `release` rises with every change. `version` rises when a change can break a caller: it
  removes an operation, removes or changes a field, removes an input or requires a new one, changes a result or tightens
  access. `release`, `version` and every `revision` are at most 1,000,000.
- **Revision.** An offer needs a higher `revision` when its promise changes: a field of the offer, `business.seller`,
  `business.refunds`, or for an operation it covers the steps, source, result, inputs, access or `limit`, also of the
  operations that its steps use. New fields, new optional inputs, indexes, `credit`, descriptions, the order of
  `covers`, `ended`, `business.support`, `free` and `claim.within` are no part of it. `168 hours` equals `7 days`. A
  higher revision is allowed without a change, and a new offer can start at any.

## What the fields mean

- **`price`, `over.amount` and `ceiling`** include all taxes. The buyer is never charged more than the number in the
  file.
- **`over`** is `{ amount, for }`. After `includes`, each started bundle of `for` uses is charged in full, as long as the
  total stays within the `ceiling`. Uses available = `includes` + floor((`ceiling` - `price`) / `over.amount`) * `over.for`.
  Example: `includes: 100`, `price` 900, `over: { amount: 100, for: 20 }`, `ceiling` 1250. The 101st use costs 100 more.
  Three bundles fit, so there are 160 uses and the buyer pays at most 1200.
- **`every`.** `once` never renews. `month` charges the price again each month, at the revision that was bought, until
  the buyer cancels or the seller stops the renewals of an ended offer with notice; then it runs to the end of the paid
  month. Each month has fresh uses and a fresh ceiling, and nothing carries over.
- **`ended: true`** stops the sale: nobody new can buy the offer, and its buyers keep it, renewals included,
  until the seller stops those with notice.
- **`terms`** describes the offer. If it disagrees with the fields, the fields win.
- **`free`** is an allowance, not a cost limit: someone can register again.
- **`claim.within`** is how long an unclaimed key works, not how long a person has to claim it.
- **`refresh`** is how often the data is meant to be renewed: a promise to report. Leave room above the normal interval,
  such as `8 days` for a weekly run. **`credit`** is who to name as the source. **`limits`** is what the data does not
  show, for a buyer to read.
- **`find`** matches exactly. The order of rows is stable within one edition of the dataset and one paged search only.

## What a host must do

The file cannot show these rules, and the validator does not check them. Those marked * are agreed, but not yet
supported by id.org.ai.

- **Launch.** Run `check-startup` before anything else. A host may limit which datasets it serves, and refuses others when
  it compiles. Update the reader before a file uses a field that was added later.
- **Code.** The file has a default export with `fetch(request)`. Send a POST with the JSON
  `{ operation, input, limit }`. `operation` is `Type.verb`, and `limit` is 1 for a single result. The answer is the
  JSON `{ rows: [...] }` with status 200, and no rows is a miss. Any other status is an error. Give it no network, key,
  identity or price. Refuse rows that do not fit the type, or that differ from the input: only inputs that are also
  fields of the result are compared, exactly. `check-startup` only reads the text of the file for imports, and cannot
  see code that is built at run time. Your rule of no network and one file is what holds.
- **Data.** Show the date of the edition, and of the last successful check for new data if you know it. Keep serving older
  data, and mark it late when `refresh` has passed since that check, or since the edition's date if you do not know the
  check. Example with 8 days: an edition from 1 January, checked on 8 January with nothing new, is not late on
  10 January.
- **Calls.** Refuse a `find` without any input, and an input in another form than its type, such as a `date` of
  `31-01-2026`. That is a refusal, not a miss. If an optional field that feeds a step is absent, the call is a miss.
- **Uses.** A call that returns a result is one use, also of an operation with steps. Each page is one call. A miss, an
  empty page, a refusal, an error and a retry are none. Calls to an `anyone` operation never spend `free` or an offer.
  Apply your own abuse limit to them, and limit registrations.
- **Order of spending.** First `free`. Then the included uses of every live purchase: the one that ends first before the
  others. Only then `over`, again the purchase that ends first before the others. Apart from uses held by running calls,
  nobody pays extra while they hold uses they already paid for. A monthly purchase ends here with its current paid
  month. For equal times, the earlier purchase goes first. A use held by a call that is still running counts as spent,
  so the next call may start `over`, even if the running call later misses and gives its use back. If the call that
  would start a bundle returns no result, that bundle is not charged. The ceiling still holds.
- **Retry.** A call is a retry only if it repeats an idempotency key from the same identity with the same operation and
  input. It returns the original result and uses nothing. Only a call that returned a result is stored: after a miss, a
  refusal or an error, the same call with the same idempotency key runs again, and is one use if it now returns a
  result. The same idempotency key with a different operation or input is refused, also after a miss, a refusal or an
  error. Of two calls with the same idempotency key at the same time, the second never runs as well: it waits, or is
  told to try again. Two calls without one are two uses. An idempotency key is remembered for at least 24 hours.
- **Periods.** `free` counts by UTC calendar hour, day or month; `once` is for the life of the identity. An offer's
  `month` runs from the time of purchase to the same day and time in the next month, UTC, or that month's last day if it
  is shorter, always counted from the original purchase day. A late payment never moves that day: due on the 1st and
  paid on the 5th, the month still ends on the 1st of the next month, and from the 1st to the 5th the offer covers no
  calls. A month that was never paid is never charged later. A purchase that stays unpaid for 30 days, counted from the
  day the first missed charge was due, ends by itself. `expires` also runs from the time of purchase.
- **What a buyer keeps.** Every field of the offer stays as bought, except `ended`, which follows the current release.
  `business.seller` and `business.refunds` stay as bought too: a monthly purchase keeps being charged by the seller it
  was bought from. Operations follow the current release, so fixes reach everyone.
- **Taking something away.** A planned release waits while a live purchase covers an operation from which it takes
  something away: it removes the operation; removes a returned field, changes its type or makes it optional; requires a
  new input, removes one or changes its type; tightens access; or lowers `limit`. `takenAway(previous, next, covered)`
  names these. `covered` lists the operations that live purchases cover. Pass it, because a purchase keeps what it was
  bought with: without it, only what the offers in `previous` cover is checked. A change of source, code, steps or data
  is not one.
- **Live purchases.** A `once` purchase is live until it expires or is refunded, even when its uses are spent. A monthly
  one is live until the end of its last paid month once it is cancelled or its renewals are stopped, or until it ends
  because it stayed unpaid for 30 days.
- **Urgent withdrawal.** A rollback or an urgent withdrawal never waits. Record which live purchases lost something, and owe
  each the restored operation or a refund of the unused part.
- **Rollback.** It makes an earlier release current again, with the same file and digest, so no number changes and
  `--previous` does not apply. Purchases keep the revision they were made at. The next new file needs a `release`, and each
  changed offer a `revision`, higher than any ever published. Check that yourself: the validator sees only two files. An
  offer that ended after the earlier release is on sale again. Show that in the plan for the rollback; a new release can
  end it again.
- **Releases to compare.** Compare a new file with the newest one ever published, not with the one that is current. Run
  `takenAway` against every release that live purchases were made under, and always against the current and the newest,
  and join the results. Example: release 1 has an operation B and an offer that covers it. Release 2 removes both. You
  roll back to 1, and someone buys. Release 3 has no B. Against 2 nothing is lost; against 1 the buyer loses B.
- **Ended offers.** Start no new checkout for an ended offer. Every checkout has an expiry, and one that was already
  open counts if it is paid before that, because the buyer paid for what they were shown. If what was paid for can no
  longer be delivered, the buyer gets a full refund. The seller can stop the renewals of an ended offer with at least 30
  days' notice to its buyers. Each purchase then ends with its paid month, so one buyer cannot hold back a removal for
  ever.
- **Removed offers.** To stop a sale, the file sets `ended: true`. Refuse a file that removes an offer while a live
  purchase of it is left, and never let a removed name be used again, unless a rollback brought that offer back.
- **Unclaimed keys.** An unclaimed key that has bought nothing stops after `claim.within`. A purchase keeps it working
  until what it bought expires, if that is later.* While a month is unpaid, the key of an unclaimed agent counts as
  stopped, unless `claim.within` has not passed yet or another purchase is live and paid.* A stopped key works again once its
  agent buys or is claimed.* So checkout accepts a key that stopped for this reason as proof of who is buying, but never
  a revoked one.* Until the purchase has been applied, a stopped key is accepted only at checkout, never for a free or
  paid call.* A purchase or a claim never brings back a revoked key or a frozen identity.*
- **Claim window.** A person can claim an agent for 30 days after it registers, or for 30 days after the last thing it
  bought ends, if that is later.* This is the same for every startup. A definition cannot change it, and it is not
  `claim.within`.
- **Identity.** Purchases, free use and use counts belong to the identity, not the key. They carry over to a key issued
  after a claim, and claiming resets nothing.*
- **Owner.** A claim makes the person's identity B the owner of the agent's identity A, which keeps its id for good.
  Verification of A's key then returns `id: A`, `level: account` and `owner: B`. Before a claim `owner` is absent.* If the
  person has no identity yet, the claim creates one, so `account` always has an owner. Purchases and counts stay on A
  and are never merged or moved. Never match identities by email.
- **Left to the host.** Web addresses, response shapes and how long a cursor lasts belong to the host's own contract,
  not to this format.

A host must pass this example: `legal-entities.yaml` has `claim.within: 24 hours`. An agent registers at 10:00, buys
`lookups` at 11:00 and is never claimed. At 10:01 the next day its key still works, and its paid calls remain. An agent
that registered at the same time and bought nothing is refused.

A host fails if, after the claim, verification of A's key returns B as the id, so that A's remaining paid calls disappear.

## How format 1 may grow

Existing files stay valid and keep their meaning. New fields are optional, and leaving one out means today's behaviour.
What is refused today may be allowed later: a new value of a field, a higher limit, or what is reserved. Reserved are the
source `live`, for a proxy to another API, the access `internal`, for an operation that is used only as a step, other
field types, and the input names `cursor`, `scope` and `spend`. A change that makes an existing file invalid, or gives it
another meaning, is format 2. Hosts update their reader first.
