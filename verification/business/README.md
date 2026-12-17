# Can this startup deliver what it sells?

A support desk bills the customer once on confirmation. An agent earns credit
only if it solved the problem without human help and the answer lasts seven
days. A day-three recurrence reported on day eight reverses that credit.
The customer's accepted fee stays the same.

Run `pnpm verify:business` after the [workspace setup](../README.md).
The example tries an internal event log and a simulated partner statement for
each of two startups. Every run repeats 70 shared comparisons and 60 checks
of the startup's price. All observations are synthetic and unsigned.

| What changes | Who defines it | What the verifier checks |
| --- | --- | --- |
| Operating requirements | [Business model](./support.mjs) | Each system, role, team, function, process, workflow, API and service has named checks and explicit prerequisites. |
| Capability | [Shared feature](./support.feature) | A lasting resolution depends on the entire support service, including review, authority and late notices. |
| Playbook | [Implementations](./playbook.mjs) | Each implementation supplies observations against the same reviewed requirements. A builder can vary the implementation independently. |
| Startup and offer | [Basic](./basic.feature) and [Plus](./plus.feature) | The accepted fee is 99 or 199 US cents. The offer also requires the resolution capability. |
| Release | [Verification host](./check.mjs) | Evidence belongs to one startup, tenant, environment, lifecycle state, release, playbook revision, model and set of offer terms. |

## Define a small operating model

```ts
import { defineOperations } from 'business-as-code'
import { bindStartupOperations, defineStartup } from 'autonomous-startups'

const model = defineOperations({
  id: 'support',
  version: '1',
  parts: {
    desk: { kind: 'team', checks: ['specialist-review'] },
    resolve: { kind: 'capability', checks: ['durable-credit'], requires: ['desk'] },
    plan: { kind: 'offer', checks: ['customer-fee'], requires: ['resolve'] },
  },
})

const startup = defineStartup({
  name: 'Basic',
  business: { name: 'Support' },
  offers: [{
    name: 'Ticket resolution',
    version: '1',
    pricing: { model: 'per-use', pricePerUnit: 0.99, currency: 'USD' },
    endpoints: [],
  }],
})

const subject = bindStartupOperations(startup, model, {
  tenant: 'basic',
  environment: 'test',
  release: 'build-1',
  playbook: 'internal@1',
  offers: { plan: 'Ticket resolution' },
})
```

Every part needs at least one check. Each check belongs to exactly one part.
Reuse a part through `requires`. Every offer must directly require a
capability. Unknown references and cycles are errors. Bind each registered
offer once, including offers that share a capability.

## Check an implementation and replay its evidence

1. Supply the business rules and finite inputs separately from the playbook.
   [prepareOperations](./operations.mjs) binds each check's owner and
   prerequisites into the expected table. Review the feature and the table
   changes together. For example, run
   `pnpm --silent verify:business --propose support` to print a proposal.
2. Run `checkSubject` for each reviewed profile. A playbook supplies an
   observer per check ID. A missing observer leaves the check inconclusive.
3. Give [replayOperations](./operations.mjs) a trusted subject, approved
   feature texts keyed by profile name, and the corresponding evidence.
   It runs without importing a playbook. It recomputes the check results and
   passes them to `evaluateOperations`. Only the trusted verifier should
   supply those results.

```sh
pnpm --silent verify:business --json > /tmp/support-runs.json
```

Inspect `runs[].report.parts` and `controls` in the report. Each part has its
own verdict and an effective status that includes its prerequisites.

| Deliberate change | Capability | Offer's own fee check | Effective offer |
| --- | --- | --- | --- |
| Award agent credit on day six | Fail | Pass | Fail |
| Omit specialist review evidence | Inconclusive | Pass | Inconclusive |
| Charge the Plus price at Basic | Pass | Fail | Fail |

The verifier also rejects mixed releases and a model that drops a reviewed
prerequisite. To reproduce a run, retain the approved profiles and subject
independently of the report. A real host must authenticate the tenant and
observations and identify the complete code and configuration by immutable
release. The fixture uses local labels. These checks cover the declared
finite inputs. They grant no authority to deploy, sell or charge a customer.
Actual resolution rates and business outcomes require separate measurements.
