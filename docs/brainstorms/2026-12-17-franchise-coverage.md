# Can agents run the business autonomously?

Working review of `primitives.org.ai` at [83ab7a0](https://github.com/dot-org-ai/primitives.org.ai/commit/83ab7a0f098ee7ab0e26bd0da39473ab45ea49ea), 17 December 2026. This is a proposed coverage baseline. It changes no package contract.

**Ten of 69 candidate systems have at least one identifiable business rule exercised by a finite comparison. None has evidence here for a complete, independently observed operating cycle.** Count the ten as a measure of breadth. A check for quote precision covers a small part of selling. It says nothing about the fraction of engineering work left.

**The franchise prototype is a reproducible agent-operated business.** Give agents a reviewed definition, an objective, a fresh tenant and authorized resources. Can they win a customer, fulfill the promise, handle an exception, settle the money, close the books and improve the next cycle without a human operating the business? A team is a group of accountable roles. A single agent can fill several compatible roles. Assign an independent decision to a genuinely independent principal when policy requires one.

## Proving autonomy

1. **Start twice.** Instantiate the same definition for two startups with separate customers, resources, permissions and terms. Verify that every required role can be filled and every required action has an executable route. A hundred agents idle behind an unassigned approval queue fail this test.
2. **Remove hidden human work.** Run discovery, sales, delivery, support, collections, the reporting cycle and a permitted improvement without a founder prompt, manual routing, data repair or discretionary human approval. Count an internal human intervention anywhere in the chain, including work quietly outsourced to a provider. Record buyer choices, external attestations and required human acts distinctly. Unknown provenance makes the corresponding autonomy claim inconclusive.
3. **Replace agents in flight.** Interrupt the operating agents after an external charge and before its receipt. Revoke their leases. Fresh agents get only the definition, authorized durable state, active commitments and evidence. Require one charge, one accountable owner, no lost deadlines and no access by a former agent. Repeat under a different model and playbook version.
4. **Prove both completion and restraint.** For each eligible case, require a correct result within the allowed window or the contractually correct refusal. A stalled queue, unreported failure or absent evidence cannot count as success. Keep safe refusals distinct from delivered orders. Apply mandatory controls even when an outcome metric would improve by bypassing them.

For each release and time window, freeze the population of due obligations before measuring results. Record fulfilled, validly refused, blocked, overdue and unknown outcomes, and whether a human operated any step. Publish counts for human interventions, human minutes, required external acts, exceptions and broken promises alongside the outcome rate. An empty denominator is inconclusive. A supported claim of **100% autonomous operation** requires all in-scope obligations resolved correctly and on time, no unaccounted intervention and zero human operating work. Identify separately any path that needs a human signer, provider or reviewer. Its execution cannot be described as wholly agent-performed. An agent can still prepare, route, track and reconcile that dependency autonomously.

## What the numbers mean

I used the public startup view of the Startup Builder registry (snapshot `043ab4cc2`) as a **candidate inventory**. In `startupbuilder.dev`, apply `siteRegistry(loadRegistry())` from `lib/studio-bound.ts` and `registry/index.ts` then select public rows. This excludes Studio-only operations. It lists 69 systems, 15 opt-in, with 385 example jobs across the 66 that specify benchmarks. A specific business needs a narrower, reviewed set. Its jurisdiction, company, product, customers, channels, workforce and lifecycle may introduce additional obligations. The inventory is biased toward software and digital services. It is not a universal standard.

[EMyth’s seven systems](https://www.emyth.com/inside/7-essential-business-systems) supply a second lens on leadership, management, marketing, lead generation, sales, fulfillment and finance. [Its system design guide](https://www.emyth.com/inside/how-to-create-a-sustainable-business-system-the-emyth-way) connects roles to results and documented work. [APQC’s cross-industry framework](https://www.apqc.org/resource-library/resource-listing/apqc-process-classification-framework-pcf-cross-industry-pdf-13) is a useful check for missing supporting processes as work crosses departments. The judgments and proposed tests below are specific to this review.

| Strongest evidence credited | Systems | Interpretation |
| --- | ---: | --- |
| Finite | 10 | A named, bounded behavior in a primitive or the support simulation can be compared to expected results. |
| Runnable | 26 | A relevant calculation, queue, builder or adapter exists. I did not identify a checked operating rule at this level. |
| Definition | 28 | There are useful records, interfaces or compile-time checks. A typed record alone cannot fulfill the job. |
| Gap | 5 | Only an adjacent concept, label or placeholder was identified. |

This is a manual mapping. A package-level test counts only when it exercises an identifiable business rule for the row. Generic storage, access or retry machinery is credited where it directly implements the named behavior, never to every consumer. The basic customer fee and durable resolution checks are local simulations. Excluding those two leaves **8/69**. Site composition and hypothesis evidence are compile-time checks. Every row still needs the operating test in the last column, among others. Each row has equal weight regardless of risk, size or dependencies. The 29 company capabilities below overlap with these systems and must not be added to the denominator.

### Measured separately

- The [approved profile](../../verification/primitives.feature) passed 3,327 comparisons in 85 properties across 28 packages. Five properties belong to `business-as-code` and four to `autonomous-startups`. The [support exercise](../../verification/business/README.md) repeated 130 comparisons for each of four combinations. These are bounded checks with unsigned evidence.
- [Business entities](../../packages/business-as-code/src/entities/index.ts) expose 103 keys in 17 groups. Two pairs alias the same records, leaving 101 distinct objects. An action name is vocabulary. A verb needs a binding, authority, observable effects and an independent oracle before it can be considered verified.
- The reference view includes 11 teams, 40 roles, 64 processes, 79 workflows, 351 steps, 63 plays, 73 metrics and 107 capabilities. These are requirements candidates. They have no implied runtime coverage in this repository.
- All 40 roles default to an agent occupant and have purpose, results, cadence and handoffs. A declared occupant does not prove that a worker has run the role. 31 state standards, 13 state limits, nine state mandates and six have explicit approval rules. An empty field can mean an inherited default. Surface the effective rule and its source before judging a seat vacant or overpowered.
- Of 64 processes, 37 have an accountable role and a responsible list, 21 name a service level and 58 are referenced by a workflow. 35 define a learning loop and 29 cite an exemption. Ask who answers for exceptions on the other processes.
- All 351 steps name an actor. 326 name a verb and all 326 match a declared grant. Those steps use 261 of the 381 distinct role and verb pairs. Classify the remaining 120 as intentional manual use, missing workflow or excess authority. Only four steps explicitly supply `doneWhen`, three specify a standard, two give examples and three specify compensation. Prose or inherited contracts may supply more. Count these as explicit fields only.

## Six counterexamples worth keeping at the audited revision

1. [Startup validation](../../packages/autonomous-startups/src/validate.ts#L78) accepts a running fixture with a business name, a service with no endpoints and an agent. Its only warning was an empty tool list. A [process](../../packages/business-as-code/src/process.ts#L233) with a name and a [manual workflow](../../packages/business-as-code/src/workflow.ts#L241) with a trigger also validate with no steps or actions. None of these validators asserts franchise completeness.
2. [Operating dependencies](../../packages/business-as-code/src/operations.ts) correctly propagate missing checks on declared parts. A two-part model containing only a capability and its offer passes with two supplied pass results. Omitted accounting or support has no node from which to propagate failure. An independent list of applicable obligations must precede evaluation.
3. [Service verification](../../packages/services-as-software/src/v3/service/verify.ts#L340) failed a local code-only service requiring a reviewer signature. With the same unsigned service and an input-only fixture, it passed. The default fixture copies the declared predicate and a supplied fixture can omit it. Required predicates must hold for every fixture. A fixture may add assertions. A concurrent working-tree change already rejected the unsigned input-only fixture when I repeated this probe. The finding above is pinned to the audited commit.
4. The [invocation runtime](../../packages/services-as-software/src/v3/invoke/runtime.ts#L130) emitted a simulated evaluator approval and closed a dispute immediately after entering human review. The [transition table test](../../packages/services-as-software/spec.mjs#L19) verifies legal edges. Test the full trace, including indefinite waiting, restart, expiry, independent review, decision and remedy.
5. After in-memory [provider registration](../../packages/digital-tools/src/providers/index.ts#L215), lookup failed for 7 of 24 advertised IDs. They were `sales.hubspot`, `form.typeform`, `code.github`, `commerce.shopify`, `meeting.zoom`, `task.todoist` and `project.linear`. The [Mailchimp registrar](../../packages/digital-tools/src/providers/marketing/index.ts) is separate. A discovery contract should resolve every advertised operation to the expected version, capability and mode without contacting a provider.
6. [Money](../../packages/business-as-code/src/finance/types.ts#L13) stores integer minor units as bigint. [JSON evidence](../../packages/digital-specs/src/verify.mjs) rejects a raw `money(99n)`. The [ledger](../../packages/business-as-code/src/finance/ledger.ts) states balance as a comment. [createStatement](../../packages/business-as-code/src/financials.ts#L274) packages lines supplied by its caller, even when they fail to balance. Define a versioned exact wire format for quantity, currency and scale, validate before posting and derive statements from postings.

## Coverage outside the package profile

The adjacent franchise research contains a deep pool of scenarios. A separate read-only parse of `sb-pocs` at `f071e434` under `docs/research/portfolio-curation/franchise/workflows` counted 955 files after excluding fixtures. These are design inputs for the primitives. The simulation uses a stand-in runtime with shared generic operations and stubs. I counted the blocks and inspected the existing test reports without rerunning that entire suite.

| Area | Workflow files | Runnable blocks | Test blocks | Typed outcome | Guard only | Prose target |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Data | 17 | 32 | 65 | 4 | 6 | 7 |
| Engineering | 38 | 95 | 212 | 8 | 8 | 22 |
| Finance | 60 | 145 | 337 | 10 | 17 | 33 |
| Legal | 34 | 80 | 173 | 3 | 27 | 4 |
| Marketing | 39 | 83 | 169 | 5 | 2 | 32 |
| Ops | 57 | 109 | 255 | 18 | 14 | 25 |
| Product | 72 | 168 | 399 | 20 | 10 | 42 |
| Sales | 93 | 204 | 500 | 17 | 7 | 69 |
| Strategy | 12 | 25 | 62 | 1 | 2 | 9 |
| Support | 21 | 51 | 113 | 5 | 2 | 14 |
| Trust | 53 | 154 | 323 | 3 | 13 | 37 |
| All startups | 496 | 1146 | 2608 | 94 | 108 | 294 |
| Studio | 459 | 1073 | 2559 | 31 | 129 | 299 |
| All | 955 | 2219 | 5167 | 125 | 237 | 593 |

Of the 496 startup files, 279 use an agentic function and 25 explicitly reference a human function. Seventeen contain both. The remaining 471 files without an explicit human function may still call a provider or workflow that involves one. Static analysis cannot establish operational autonomy. The combined collection includes 40 seeded goals with 227 key results referencing 101 distinct metrics. It links at least one workflow to every key result. Conversely, 54 of 125 typed outcome metrics have no link to an active key result under that model. None of the 955 files declares a measured outcome in its metric status. The checked-in `VERBS-REPORT.md` counts 4,691 distinct names called, of which 1,452 resolve only to stubs and 450 are unresolved. A test that counts an attempted call cannot establish its effect.

Use the smaller design experiment alongside that corpus to pick stable abstractions. Its `franchise/reboot/model/build-index.ts` checker reads 238 records, including 14 process loops, 54 plays, 26 capabilities with 72 verbs and 31 conditional rules. Structural checks returned zero errors and 97 warnings. These overlapping views should stay outside the system count. Start with examples that expose a boundary, then graduate the rule shared across implementations.

## What a complete definition should expose

Use one reviewed source for the operations manual, typed authoring, executable checks and evidence index. Derive the graph and the human view from the same version. Keep the stable rules small enough to explain without reading a playbook. Respect the [existing distinctions](../../CONTEXT.md) among a role, the worker filling it, a function kind, its audience and the degree of oversight.

| Layer | Smallest useful contract | Failure the verifier must expose |
| --- | --- | --- |
| Applicability | Product kind, territory, lifecycle, legal operator, seller, funding model, workforce and channels determine which obligations apply. Each row is required, delegated, conditionally inactive or explicitly excluded with rationale and review date. | A template drops a required system, references an expired exemption or silently inherits another company’s approval. Unknown applicability leaves readiness inconclusive. |
| Strategy and OKRs | A hypothesis, decision owner, objective and measured key result have distinct IDs. Name the source, cohort, period, denominator, minimum sample, late data rule and counter-metric. | A renamed team inherits someone else’s evidence, duplicate events inflate the rate or synthetic revenue moves a real target. |
| System and role | Give each system an accountable seat, records, controls and an on-call path. A role contract owns results, standards, permissions, limits, review schedule, backup and handoffs. | The only authorized approver is also the requester, no substitute can do the work or a former occupant retains authority. |
| Agent and function | Bind the current worker to a role and release. Declare the function kind, typed input and output, tools, allowed effects, budget, timeout, refusal cases, fallback and evidence. | A model upgrade changes behavior, invents a receipt, exceeds cost or acts beyond its grant. Replay recorded outputs for deterministic policy checks and run fresh sampled evaluations separately. |
| Process and workflow | A process owns a business outcome. Workflows implement the triggers, transitions, deadlines, retries, compensation, exception queue and completion evidence. | Every individual transition is valid but the ordered history skips an obligation, loses the task or settles twice. |
| Feature, API and offer | Trace a customer problem through a feature and acceptance examples to a versioned operation, entitlement, price, fulfillment rule, remedy and support promise. | The API permits something the contract forbids, an agent cannot invoke a published capability or a changed offer reuses the previous verdict. |
| Playbook | Choose tactics, prompts, channels, suppliers, staffing and experiment variants within those constraints. Retain a baseline, stopping rule, independent evaluator and rollback target. | A higher conversion rate hides extra refunds, worse margin or a mandatory control that disappeared. |
| Startup and actual operation | Bind company, startup, workspace, tenant, environment, release, terms, policy and current authority to durable observations. Keep historical evidence separately from current permission. | A second startup, test run, stale approval or superseded release can reuse a prior result. |

A complete answer needs distinct verdicts for applicability, definition completeness, conformance on finite inputs, runtime policy enforcement, independently observed effects and measured outcomes. An agent may prepare a reserved action, request a qualified decision, wait and escalate. Automation can cover that entire process while the decision itself remains with the appropriate actor.

### Which agent is filling this role for this action?

Keep the **role contract** stable while experimenting with its occupants. In the current source a [department and team](../../packages/business-as-code/src/organization.ts#L191) organize roles. [Position](../../packages/business-as-code/src/organization.ts#L381) already pairs a role with an optional worker, team and dates. The [agent configuration](../../packages/autonomous-agents/src/types.ts#L181) includes a role, system instructions, tools and model. The [worker](../../packages/digital-workers/src/types.ts#L260) can carry an identity reference and a dispatcher. Reuse these relationships. The following is a proposed view of the references, with illustrative IDs only.

```ts
const assignment = {
  startup: 'helpdesk',
  team: 'customer',
  role: 'resolution-specialist@3',
  agent: 'agent:ada',
  profile: 'support-expert@7',
  harness: 'case-runner@4',
  model: 'model-a@12',
  mandate: 'resolution-only@2',
  revision: 18,
}
```

- **Role** defines required outcomes, permitted actions, standards, key results and where decisions go. A workflow requests the role. A team can have several agents eligible for it.
- **Agent identity** determines who acted. Use an authenticated principal, independent of its display name, persona and provider. Changing a model can preserve identity. Copying a profile to a different agent confers neither identity nor privileges.
- **Profile** versions the agent’s expertise, persona, voice and behavioral principles (sometimes called its soul). Those preferences operate within mandatory policy. The **harness** runs the agent, mediates tools and memory and enforces execution limits. A harness can select different models for different functions. Retain the actual model revision and tool versions in each action’s evidence.
- **Assignment** identifies which agent may act in which role, for which startup, until when, under which limits. Check both current grants and role requirements each time an effect is committed. One agent can fill compatible roles. It cannot approve its own work by changing hats or using a different model.

Run two agent profiles against one contract. Route disjoint cases to the candidates and give each case one current owner. In a shadow test the challenger observes inputs but emits no real effects. Compare durable resolution rate, complaints, latency and cost on matched cohorts. On a switch, preserve case history and revoke the old assignment. Pending work resumes under the new worker’s own authority. Recheck behavior after a profile, model or harness change even if the role definition is identical.

### One feature traced through the business

For a support subscription, the promise is a lasting resolution. The process owner is Customer Lead. The support agent may propose an answer and retrieve current guidance. A qualified specialist agent handles escalations in the proposed autonomous variant. The current support fixture explicitly routes escalations to a human and therefore cannot demonstrate this variant. The customer confirms. The billing worker uses the original terms. A reviewer decides disputes independently. Finance reconciles the result. Swapping a model or supplier must preserve those responsibilities.

- **Invariant** — no fee without eligible acceptance, at most one fee per resolution, no self-confirmation, and no credit for an assisted answer under this offer.
- **History** — confirm twice, lose an acknowledgment, restart, then receive a day-three recurrence on day eight. Recompute agent credit using occurrence time. Preserve the independent customer fee rule and apply any separately contracted remedy.
- **Key result** — for one release and period, divide unassisted confirmed answers still resolved after the window by the eligible mature cohort. Publish the denominator, assistance, exclusions, late corrections, source and sample size. Track complaints, cost per lasting resolution and refunds alongside it. Treat a small sample as insufficient.
- **Experiment** — change routing or knowledge retrieval in the builder. Promote only after replaying the same mandatory controls, meeting the outcome threshold and recording who decided. The measured result has a time window. Its interpretation can change when new evidence arrives.

## Systems and proposed acceptance tests

The last column describes new tests. A source link names the strongest relevant example found, or the nearest adjacent definition where a gap remains. Some systems are optional even in the reference inventory.

### Direction

| System | Evidence | Existing example | Next test |
| --- | --- | --- | --- |
| Goals | Finite | [Weighted progress preserves each goal’s reading](../../verification/primitives.feature#L503) | Rebuild one KR from its cohort after late data and never count synthetic revenue. |
| Discovery | Definition | [Hypothesis, evidence and decision types](../../packages/hypothesis-evidence/spec.mjs) | One interview cannot count as two buyers or validate a different problem. |

### People

| System | Evidence | Existing example | Next test |
| --- | --- | --- | --- |
| Workforce | Finite | [Vacancies remain open without a qualified worker](../../verification/primitives.feature#L383) | Swapping agents transfers pending obligations while revoking every prior grant. |
| Hiring | Definition | [Opening, candidate, interview and offer records](../../packages/digital-tools/src/entities/recruiting.ts) | An accepted offer cannot activate a worker before required checks and access approval. |
| Pay runs | Definition | [Pay stub and benefits records](../../packages/digital-tools/src/entities/hr.ts) | A duplicate provider response pays once and register totals reconcile to cash and obligations. |

### Demand

| System | Evidence | Existing example | Next test |
| --- | --- | --- | --- |
| Waitlists | Gap | [Waitlist label only](../../packages/business-as-code/src/entities/offerings.ts) | One verified identity gets one place and an opted-out buyer receives no invite. |
| Referrals | Definition | [Affiliate and commission fields](../../packages/business-as-code/src/entities/partnerships.ts) | Two referrers cannot claim the same buyer and a timely refund reverses credit. |
| CMS | Runnable | [Content registration](../../packages/digital-products/src/content.ts) | Only the approved version can publish and every channel can retract it. |
| Forms | Runnable | [Form and response adapter](../../packages/digital-tools/src/providers/forms/typeform.ts) | A replayed submission creates one lead with the original consent terms. |
| Sequences | Runnable | [Campaign scheduling and sending](../../packages/digital-tools/src/providers/marketing/mailchimp.ts) | An unsubscribe between scheduling and sending cancels all affected messages. |
| Ads | Definition | [Campaign, audience and budget records](../../packages/digital-tools/src/entities/advertising.ts) | Concurrent channel purchases cannot exceed the remaining approved spend. |
| Social | Definition | [Social post record](../../packages/digital-tools/src/entities/marketing.ts) | A rejected claim cannot be republished through a scheduled variant. |
| SEO | Definition | [Page metadata and tracking fields](../../packages/digital-tools/src/entities/marketing.ts) | An unsupported claim never reaches an indexed page and a retired URL redirects once. |
| Webinars | Definition | [Webinar and registration records](../../packages/digital-tools/src/entities/video-conferencing.ts) | A canceled event suppresses reminders and attendance excludes registrants who never joined. |
| Reviews | Definition | [Customer review data](../../packages/digital-tools/src/entities/ecommerce.ts) | An unverified review cannot be labeled as a verified customer endorsement. |
| Media production | Runnable | [Media management adapter](../../packages/digital-tools/src/providers/media/cloudinary.ts) | A revoked source license prevents publication of every derived asset in scope. |
| Email list | Runnable | [Subscriber management](../../packages/digital-tools/src/providers/marketing/mailchimp.ts) | An old import cannot re-enroll a subscriber who withdrew permission. |

### Sales

| System | Evidence | Existing example | Next test |
| --- | --- | --- | --- |
| CRM | Runnable | [HubSpot contacts and deals](../../packages/digital-tools/src/providers/crm/hubspot.ts) | Two channels for one buyer produce one party and a reversible merge. |
| Prospecting | Definition | [Lead and activity records](../../packages/digital-tools/src/entities/crm.ts) | An ineligible prospect is excluded before enrichment or paid outreach. |
| Quotes | Finite | [Tier determines exact minor units and currency](../../verification/primitives.feature#L233) | Expired quotes require fresh acceptance and discounts require the right authority. |
| Scheduling | Runnable | [Availability and booking adapter](../../packages/digital-tools/src/providers/calendar/cal-com.ts) | Simultaneous requests yield one slot and a cancellation cannot free a new booking. |

### Customer

| System | Evidence | Existing example | Next test |
| --- | --- | --- | --- |
| Support | Finite | [Simulated confirmation, assistance and late reopenings affect credit](../../verification/business/support.feature#L53) | A disputed delivery stays open until an independent decision and remedy receipt arrive. |
| Knowledge base | Runnable | [Knowledge page adapter](../../packages/digital-tools/src/providers/knowledge/notion.ts) | An answer cites the applicable published version and escalates on expired guidance. |
| Success | Runnable | [Retention and churn calculations](../../packages/business-as-code/src/metrics.ts) | No activation from a signup alone and no saved renewal without a retained paid account. |
| Problem board | Gap | [Problem is a placeholder](../../packages/autonomous-startups/src/demand.ts) | Merge duplicates while retaining votes, evidence and customer visibility boundaries. |

### Delivery

| System | Evidence | Existing example | Next test |
| --- | --- | --- | --- |
| Commerce | Runnable | [Product and order adapter](../../packages/digital-tools/src/providers/ecommerce/shopify.ts) | Two receipts for the same order reserve inventory once and cancellation releases it. |
| Work queue | Finite | [Only the first eligible claimant gets the task](../../verification/primitives.feature#L335) | After a lease expires, the old worker cannot finish or bill the reassigned job. |
| Supplier onboarding | Definition | [Vendor records](../../packages/business-as-code/src/entities/partnerships.ts) | Suspension blocks new work and sends outstanding obligations to a qualified replacement. |
| Dispatch | Runnable | [Worker eligibility and task routing](../../packages/digital-tasks/src/queue.ts) | A late acceptance cannot double-book a job already reassigned after decline. |
| Listings | Runnable | [Marketplace listings and persistence](../../packages/services-as-software/src/v3/marketplace/persistence.ts) | A revoked listing cannot be sold through a stale cached channel. |
| Matchmaking | Gap | [Marketplace demand type only](../../packages/services-as-software/src/v3/marketplace/runtime-unit.ts) | Bind the seller, buyer and liability before matching and prevent duplicate awards. |
| Service delivery | Finite | [Seller evidence cannot substitute for independent approval in the checked predicate](../../verification/primitives.feature#L485) | Replay the actual delivery path and keep disputes open until a real decision. |

### Money

| System | Evidence | Existing example | Next test |
| --- | --- | --- | --- |
| Billing | Finite | [Simulated confirmation charges the accepted amount once](../../verification/business/basic.feature#L5) | A retry after a provider timeout creates one collectible invoice and entitlement. |
| Ledger | Definition | [Debit and credit shapes with a documented invariant](../../packages/business-as-code/src/finance/ledger.ts) | Reject a one-unit imbalance, duplicate cause and late edit to a locked period. |
| Spend management | Finite | [Spending above the limit escalates](../../verification/primitives.feature#L227) | Two simultaneous purchases share a budget and cannot each consume the last funds. |
| Treasury | Runnable | [Runway and liquidity calculations](../../packages/business-as-code/src/financials.ts) | Reconcile rail balances to bank deposits and separate unavailable cash. |
| Tax | Definition | [Tax IDs, rate references and invoice tax amounts](../../packages/digital-tools/src/entities/finance.ts) | Aggregate the applicable entity’s activity and require independent filing and payment receipts. |
| Earnings | Definition | [Payout interface](../../packages/business-as-code/src/finance/merchant.ts) | Hold earnings through the dispute window and reconcile each release to the provider. |

### Company

| System | Evidence | Existing example | Next test |
| --- | --- | --- | --- |
| Equity | Definition | [Investment terms, investor and share fields](../../packages/business-as-code/src/entities/financials.ts) | Reject over-allocation by share class and replay ownership after transfer, exercise and conversion. |
| Agreements | Definition | [Agreement parties, versions and signatories](../../packages/business-as-code/src/entities/legal.ts) | Changing the terms invalidates pending approvals and preserves obligations already incurred. |
| Intellectual property | Definition | [IP, trademark and license records](../../packages/business-as-code/src/entities/legal.ts) | A component with expired rights blocks release in the affected territory. |
| Corporate records | Definition | [Business and entity metadata](../../packages/business-as-code/src/entities/business.ts) | Retain the authorized resolution and external record before a new officer can act. |
| Terms and policies | Definition | [Policy and agreement metadata](../../packages/business-as-code/src/entities/legal.ts) | Reproduce the exact terms a buyer accepted after a subsequent policy release. |

### Governance

| System | Evidence | Existing example | Next test |
| --- | --- | --- | --- |
| Customer access | Finite | [Current permissions restrict reads on every tested path](../../verification/primitives.feature#L77) | Revoke a member mid-session and deny cached, API and agent requests. |
| Trust and safety | Definition | [Risk and control records](../../packages/business-as-code/src/entities/risk.ts) | A held order cannot settle on retry until the unresolved party check is cleared. |
| Privacy | Definition | [Marketing consent and date fields](../../packages/business-as-code/src/entities/marketing.ts) | A revoked purpose blocks queued use without erasing evidence under a required hold. |
| Compliance | Definition | [Controls and assessments](../../packages/business-as-code/src/entities/risk.ts) | Expired evidence removes the affected claim and schedules a new review. |
| Credentialing | Definition | [License details and expiry fields](../../packages/business-as-code/src/entities/legal.ts) | Recheck authority, credential and scope at execution after an earlier approval. |

### Product

| System | Evidence | Existing example | Next test |
| --- | --- | --- | --- |
| Sites | Definition | [Page composition and read-only types](../../packages/digital-sites/spec.mjs) | Publishing to another tenant’s domain fails and rollback restores prior routes. |
| Data editor | Runnable | [Record creation, reads and updates](../../packages/ai-database/src/memory-provider.ts) | A stale edit cannot overwrite a newer revision or disclose another tenant’s row. |
| Projects | Runnable | [Issue and project adapter](../../packages/digital-tools/src/providers/project-management/linear.ts) | A blocker arriving during review reopens the dependent release decision. |
| Product planning | Runnable | [Roadmap and feature helpers](../../packages/business-as-code/src/product.ts) | Link a requested feature to a customer problem, success criterion and tested release. |
| Changelog | Gap | [General content only](../../packages/digital-products/src/content.ts) | Only deployed changes appear and a rollback marks the affected promise withdrawn. |
| Repositories | Runnable | [Pull request creation and merge](../../packages/digital-tools/src/providers/development/github.ts) | Approval of the previous commit cannot authorize a changed candidate. |
| Flags | Definition | [Feature flag and experiment definitions](../../packages/digital-tools/src/entities/experiment.ts) | A tenant stays in its assigned cohort and a kill switch overrides every interface. |
| Files | Runnable | [Object storage adapter](../../packages/digital-tools/src/providers/storage/s3.ts) | A revoked share cannot read older object versions through a cached link. |
| Documents | Definition | [Document and version definitions](../../packages/digital-tools/src/entities/document.ts) | Amending a signed document preserves the original and requires fresh signatures. |
| Datasets | Runnable | [Dataset registration](../../packages/digital-products/src/dataset.ts) | Pin provenance and usage rights to the delivered version and reject stale partitions. |

### Reliability

| System | Evidence | Existing example | Next test |
| --- | --- | --- | --- |
| Monitoring | Definition | [Incident and risk definitions](../../packages/business-as-code/src/entities/risk.ts) | A missed availability target opens one incident and escalates when on-call is absent. |
| Status pages | Gap | [Incident data only](../../packages/business-as-code/src/entities/risk.ts) | A stale recovery event cannot clear a newer degradation or expose internal details. |

### Communications

| System | Evidence | Existing example | Next test |
| --- | --- | --- | --- |
| Mailboxes | Runnable | [Outbound email adapter](../../packages/digital-tools/src/providers/email/resend.ts) | A reassigned seat loses the prior occupant’s sender permissions immediately. |
| Discussions | Runnable | [Channel messaging adapter](../../packages/digital-tools/src/providers/messaging/slack.ts) | A repeated action on an expired approval card cannot execute the task twice. |
| Notices | Runnable | [Delivery adapter](../../packages/digital-tools/src/providers/email/sendgrid.ts) | A repeated event sends one notice to each currently eligible recipient. |
| Phone | Runnable | [SMS delivery only](../../packages/digital-tools/src/providers/messaging/twilio-sms.ts) | Tie each conversation to the right customer and honor channel restrictions at send time. |

### Learning

| System | Evidence | Existing example | Next test |
| --- | --- | --- | --- |
| Product analytics | Runnable | [Events and visitor identification](../../packages/digital-tools/src/providers/analytics/mixpanel.ts) | Merge anonymous and known activity once and preserve the original acquisition cohort. |
| Experiments | Finite | [Only measured runs can win and a required stop prevents new work](../../verification/primitives.feature#L47) | A challenger with more sales but excessive refunds cannot roll out. |
| Surveys | Definition | [Satisfaction scores and response types](../../packages/digital-tools/src/entities/support.ts) | Reject duplicate responses and retain the invited population as the denominator. |
| Evals | Runnable | [Fixture evaluation with incomplete signoff enforcement](../../packages/services-as-software/src/v3/service/verify.ts) | An input-only fixture cannot drop a required signoff or pass on simulated approval. |
| Reports | Runnable | [Query, view and dashboard builders](../../packages/business-as-code/src/queries.ts) | A dashboard value reproduces from the same dated facts and reports incomplete inputs. |

## Company, accounting and ownership

Keep the **startup**, the **legal company**, the **seller for a given order**, the **employer**, the **tenant** and the **fund** as distinct identities. One company may operate multiple startups. A startup may change operators. An investor can own a security in a company while a worker has a compensation agreement. A brand or a workspace alone establishes none of those relationships. Record the effective interval, external reference, authority and provenance of each binding.

For software scope, compare [Stripe Atlas’s formation workflow](https://stripe.com/atlas), [the SBA’s business management overview](https://www.sba.gov/counseling/manage-your-business/) and [the Open Cap Table Format event model](https://open-cap-table-coalition.github.io/Open-Cap-Format-OCF/explainers/Architecture/). [ERPNext’s accounting entries](https://docs.frappe.io/erpnext/accounting-entries), [reconciliation](https://docs.frappe.io/erpnext/bank-reconciliation) and [close](https://docs.frappe.io/erpnext/period-closing-voucher) illustrate three different software responsibilities. The checks below are proposed design tests. The entity’s approved accounting policy and jurisdiction-specific professional guidance determine the rules and who can perform a particular act.

### Books

- Give every accepted event an immutable cause ID, owner, effective time, recorded time, policy version, currency and exact amount. Reject unbalanced postings per currency, changed retries and duplicate evidence. Correct by a linked reversal or adjustment under an explicit period policy. A storage journal alone cannot tell an accountant which accounts to debit.
- Distinguish orders, fulfillment, invoices, deferred amounts, recognized revenue, credits, collection, refunds, disputes, processor fees, reserves and deposits. Maintain separate receivable, payable, payroll, tax, asset and equity schedules when applicable. Map transfers and currency conversions explicitly.
- For a simple synthetic settlement of 100.00 with a 3.00 processor fee and 20.00 refund, reconcile 77.00 to the bank under a single-currency fixture with no other adjustments. That amount alone says nothing about revenue earned. One missing fee or two candidate deposits must leave an exception. Retry out of order across a restart.
- Derive trial balance, financial statements, cash movement, aging, tax liabilities, budget variance and unit economics as of a date. Reconcile them to independent records. Lock the period, introduce a late refund and verify the approved correction path. Preserve each startup’s attribution and eliminate internal trades when computing external group revenue.

### Capital

[Investment fields](../../packages/business-as-code/src/entities/financials.ts#L470) and [compensation details](../../packages/business-as-code/src/organization.ts#L446) provide vocabulary. Build an issuer-level event history for classes, authorizations, holders, consents, consideration, grants, vesting, exercises, cancellations, transfers, repurchases, conversions and amendments. Keep a hypothetical financing separate from the recorded register. Reconstruct issued, outstanding, reserved and fully diluted views on a date with the policy that produced each view.

A counterexample for a **single-class fixture** with a pool drawn from the same authorization uses 10 million authorized units and issuances of 8.5 million and 1.5 million. That leaves zero available for a further positive reserve. Counting two grant calls and one reserve call cannot detect this. Require available capacity before publication, prevent double counting an already reserved option, conserve units on transfer, require matching consent and reject a second exercise on replay. After conversion, reconcile per-holder balances, class totals, the register and the relevant books. A fund additionally needs commitments, calls, ownership of investments, valuation history, distributions and investor reporting.

### Legal, people and delegated operations

The [legal vocabulary](../../packages/business-as-code/src/entities/legal.ts), [signature metadata](../../packages/digital-tools/src/entities/signature.ts), [payroll records](../../packages/digital-tools/src/entities/hr.ts#L616) and [finance ports](../../packages/business-as-code/src/finance/port.ts) do not establish independently verified completion for any of the following 29 reference capabilities. Some belong to the company, others to an individual startup or its operator. Where a provider owns the work, retain the accepted mandate, external case ID, status, result, effective interval and independent reconciliation. A sent request is insufficient. Record why a particular requirement applies and route a missing or expired determination for review.

| Capability | Evidence to request | Failure to exercise |
| --- | --- | --- |
| Company formation | Accepted formation record matches the intended entity and jurisdiction. | A pending submission cannot activate the company and a retry cannot create another. |
| Founding documents | Versioned signed approvals, ownership authorizations and rights assignments agree. | A changed document requires a fresh approval before an issuance. |
| Registered agent | Appointment, service address, validity dates and delivery receipts identify the same company. | Missed or undeliverable notices reach a fallback before their deadline. |
| Tax IDs | An issuer confirmation links each identifier to one company and jurisdiction. | A number for the parent cannot be treated as a subsidiary’s identifier. |
| Mailing address | Address mandate and incoming mail identify one authorized recipient. | A stale forwarding instruction cannot expose a new company’s mail. |
| Phone numbers | Provider allocation and port records agree on who currently controls the number. | A former occupant loses access after reassignment. |
| Domain registration | Registrar record, authorized owner and renewal date agree with the deployment. | Control of DNS alone cannot transfer title or authorize a sale. |
| Bank accounts | Bank attestation identifies the company, account and authorized signers. | A signer removed after approval cannot release funds. |
| Merchant account | Provider status and settlement destination match the seller for that transaction. | A second startup cannot redirect the first startup’s settlement. |
| Outside accounts | Account ownership and delegated access survive a change of worker. | Rotation removes the departing agent’s access without losing company records. |
| Notarization | Certificate, document hash, signer and completed ceremony identify one act. | Replacing the document invalidates the attached certificate. |
| Foreign qualification | A reviewed applicability decision and registry receipt cover the same territory and period. | Stale jurisdiction facts reopen the decision. |
| Corporate cards | The issuing record identifies a budget, purpose, worker and expiry. | Two concurrent authorizations cannot each use the remaining limit. |
| Company coverage | Bound coverage, named insured and effective dates cover the stated risk. | A quote cannot satisfy a requirement for an active policy. |
| Tax filings | The approved computation, accepted return, payment and ledger entries reconcile by period. | A rejected filing stays open even after money moves. |
| Annual compliance | Recurring obligations link to the correct entity, calendar and external acceptance. | A missed due date escalates even when the assigned role is vacant. |
| Licenses and permits | Issuer, activity, territory, scope and valid interval cover the proposed act. | A renewal in progress cannot silently extend an expired credential. |
| Privacy registrations | A current registration or reviewed exemption traces to the actual data handling. | A change in processing scope reopens applicability. |
| Trademark filings | Owner, territory, classes, registration and renewal dates are recorded separately. | A filed application cannot be displayed as a completed registration. |
| Patent filings | Inventors, chain of rights, docket and filing evidence belong to the same invention. | A reassignment preserves provenance and pending deadlines. |
| Payroll | Approved register, disbursements, liabilities and remittance records reconcile. | A timeout followed by a retry cannot pay the same worker twice. |
| Contractor payments | Contract, accepted work, invoice, payee and transfer match. | A disputed deliverable cannot release an unconditional payment. |
| Benefits | Election, coverage interval, deductions and provider confirmation agree. | A retroactive cancellation creates a traceable adjustment. |
| Employment eligibility | The required evidence, reviewer, due date and access limits follow the configured policy. | A missing attestation cannot be supplied by an unrelated reviewer. |
| Background checks | Purpose, authorization, provider response and retention limits match a specific request. | A prior check for a different purpose cannot satisfy a new request. |
| Common stock valuation | Valuation, applicable share class and effective interval accompany the approval. | A superseded valuation cannot satisfy a policy requiring a current one. |
| Company dissolution | Open obligations are settled or transferred before the final external record and archive. | Dissolving a startup cannot erase its company’s other businesses. |
| Operating Report | Each reporting period traces goals, decisions, unresolved work and exceptions to receipts. | Backfilled or simulated activity never masquerades as current customer results. |
| Operations Manual | The manual and active role, workflow, approval and escalation definitions share a release. | A replacement agent can resolve an exception using only the definition and authorized state. |

## Sequence the work by complete customer journeys

1. **Make an omitted obligation visible.** Build a reviewed profile for a digital service operated by a company that also runs another startup. Require dispositions for every applicable obligation. Delete the accounting system, replace a role with an unqualified agent, remove a review rule and switch the issuer. All four changes must surface without editing the profile. Keep closed-loop coverage as a separate measure from the number of APIs.
2. **Trust the verifier before trusting a launch.** Reproduce the service signoff, dispute and provider failures above with actual invocations. Pin mandatory predicates, associate independent receipts with the exact output, recover unresolved work after restart and keep the existing bounded support example as a baseline.
3. **Run the first outside order from acquisition to close.** Capture a permitted referral, merge a duplicate lead, cancel a queued send after withdrawal, accept a priced quote, deliver, escalate, resolve, invoice, refund, settle the partner and reconcile the bank. Check suppression, attribution and customer success on actual cohort windows. A lead, a signup, a paying customer and a retained customer are four observations.
4. **Exercise the company boundary.** Issue shares, grant and exercise an option, pay a contractor, close a period and move one startup to a new company on a dated transfer. Reconcile both operators before and after the cutover. The former operator’s history stays reproducible. Missing authority, ambiguous effective date or absent external evidence blocks the affected act.
5. **Replace the agents.** Fresh agents resume from the versioned definition, current grants, journal and queue, with no private prompt history or founder intervention. Run two alternative playbooks and a deliberately faulty one. Rehearse a failed provider, missed response deadline, model change, partial refund, data correction, backup restore, key-person absence and orderly shutdown. Record what required undocumented intervention and convert each finding into a new obligation or an explicit exception.

Use the next review to report how many **applicable** obligations are identified, assigned, exercised, independently evidenced and currently meeting their outcome targets. Show expired, incomplete, exempt and delegated work explicitly. A missing critical obligation blocks the relevant launch even if the average is high. A new playbook cannot make a requirement disappear.

## Reproduction

Use the [verification setup](../../verification/README.md). Run the two commands below on the audited revision.

```sh
pnpm --silent verify:primitives
pnpm --silent verify:business
```

For the reference counts, load the registry at the stated revision, apply its `siteRegistry` filter and keep rows marked public. Count the distinct system IDs. Flatten the step arrays under workflows, match each step’s `by` and `does` to role ID and verb, and count distinct pairs. Count an explicit completion criterion only when the step itself supplies one. Compare the current source against each proposed business test. The review is a dated manual assessment and cannot be refreshed by counting scenario names alone.
