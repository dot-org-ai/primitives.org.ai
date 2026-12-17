# Run an organization through a complete staff change

The shipping desk sells a reviewed answer and tracking instructions for USD 2.50.
Five seats handle intake, independent review, collection, delivery and support.
Every desk uses the same order ID. Each keeps its own customer promises, manual,
provider keys, appointments and books.

## Reproduce the evidence

From the workspace root with current Node 22 and pnpm 9, run

```sh
pnpm install --frozen-lockfile
pnpm exec turbo build --filter=autonomous-startups...
pnpm --filter autonomous-startups --filter business-as-code test
pnpm verify:primitives
pnpm verify:franchise
```

| Check | What runs |
| --- | --- |
| [Finite properties](../../packages/autonomous-startups/franchise.spec.mjs) | Cross three staffing or release changes with five provider outcomes, two delivery times and three kinds of participation. Compare the resulting 90 histories to an independently specified table in the [approved profile](../primitives.feature). |
| [Scale](./check.mjs) | Three Node processes open the same two SQLite files. Each of 2,048 startups promotes a qualified challenger, loses its payment reply, replaces all five agents and their models, deploys new terms and finishes the existing order. The final process checks the books, outputs, due dates and score independently of the live objects. |
| [Durable Objects](./workerd.mjs) | Four separate workerd processes reopen two SQLite-backed desk objects and a shared payment and delivery provider. A retry must leave all ten provider effects and both organization histories unchanged. |
| [Regression tests](../../packages/autonomous-startups/test/franchise-runtime.test.ts) | Check invalid buyer records, cross-month settlements, stale async callbacks, independence, evidence, isolation and revisions of policy and promises. |

The [desk](./desk.mjs) is a deterministic playbook. The [worker](./worker.mjs)
is a local test harness with synthetic identities. Never deploy that harness.
The scale check batches disk commits per phase and exercises one paid order per
startup. It measures isolation and recovery. Capacity under sustained load,
real model quality, live settlement and legal compliance need separate evidence.

## Use the two existing packages

The organization definition belongs to `business-as-code/franchise`.
Choose an applicability inventory independently of the proposed implementation.
Use `deriveApplicability(inventory, scope, facts, now)` for fact-dependent duties.
The host must recheck the review window and revocation on changing facts, releases
and time. `defineFranchise(profile, definition)` validates the required operating
graph, roles, ordered steps, offers and objectives. A role owns skills and actions.
An appointment supplies a principal, profile, persona, soul, model, harness,
grants and a time interval. Each assignment has a seat and an epoch.

The host runs the approved deployment through `autonomous-startups/franchise`.
For example, a Durable Object can use the following flow. The input variables
come from the trusted host and a buyer who authorized those exact terms.

```ts
import { openOrganization, sqliteJournal } from 'autonomous-startups/franchise'

const journal = sqliteJournal(ctx.storage.sql)
const org = openOrganization(journal, owner, host)
org.deploy(release)
org.remember(manual)
const due = org.accept(order)
const result = await org.run(order.id)
```

Deploy each immutable release once. On restart, open the existing journal with
the same trusted owner. Call `org.appoint(appointments)` to change one or many
occupants atomically. A new release can change the next offer. Accepted work
retains its original steps, terms, knowledge, price and due time. Retry using
the same order ID. A changed acceptance with that ID fails.

Only the sandboxed proposal function receives an agent job. It includes the
order, the permitted knowledge for that role and its declared prior outputs.
The host controls onboarding, qualifications, readiness checks, time, the
organization handle and every external effect. Keep model and policy references
immutable. The host must supply distinct principals when independence is required.
A shadow comparison can change an appointment within its existing grants and
expiry. It cannot issue an effect during the comparison.

## Recovery and trust

1. The host authenticates the buyer and checks all required readiness observations.
   Missing evidence blocks acceptance. Readiness should check the actual deployment,
   current staff, manual and provider access before promising a result.
2. The journal records an approved instruction before dispatch. A provider must
   bind its idempotency key to the payload, retain outcomes and deduplicate
   concurrent calls. An authoritative absence permits dispatch. An unknown
   outcome returns `waiting`. Reopen and retry when evidence becomes available.
   A stale revision also requires reopening. Never create a second order to retry.
3. A verified collection debits cash and credits deferred revenue. Final fulfillment
   moves the amount to revenue. Amounts are canonical decimal strings in minor
   units. `org.close(statement)` requires an authenticated independent statement
   matching each cash leg. Unresolved financial effects keep the affected period
   open. Use `business-as-code/finance` for standalone books and reversals.
4. `org.score(release)` counts all due orders using verified effect times. It
   keeps missed deadlines and unresolved work in the denominator. Human operating
   work fails autonomy, including outsourced work. A required outside act is
   tracked separately. Unknown provenance or an empty cohort cannot establish
   complete autonomy. Only the on-time objective currently has an evaluator.

The journal is trusted append-only storage with one stream per tenant, company,
startup and environment. It verifies sequence, scope, schema version and legal
transitions. It assumes the host prevents history replacement and rollback.
Use a durable provider for receipts and authenticate observations outside the
agent. The host must also enforce launch authority, record any manual work in
the evidence and arrange retries. Reopening replays the full stream, and books
are rebuilt from postings. Benchmark long histories before sizing production
deployments. These checks give finite, unsigned evidence for the declared cycle.
