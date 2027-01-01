@vocabulary(finite:1)
Feature: Primitive contracts

  @model(55d21b41421435334e0d9f0371cb9d7c1dac0d306b5d0766ac8a7c97b98c5b61)
  Scenario: ai-database/cascade-projection
    Given an order in a named cascade and tenant
    When the cascade writes through the Durable Object adapter
    Then only a successful write emits an order with the same shard and tenant

  @model(9568211363512bd029e8464f27b50ba78b923358202ab1f1c7907c5b73f0689e)
  Scenario: ai-database/snapshot-boundaries
    Given a private listing at an exact commit with a required owner generation and receipt
    When a projection supplies a possibly stale, foreign or divergent snapshot
    Then only the requested scope, commit and generation covering the receipt allow the read

  @model(63964bd7ea6bd25e4faab86ceb1a35a5dfda055828426c5a631f5c9ed3c13e54)
  Scenario: ai-database/relationship-snapshot
    Given a saved home linking to a listing on a second owner and a minimum seller receipt
    When a snapshot retries after lag and follows the typed link at its first successful commit
    Then the receipt survives lag and only a live target on the pinned route and commit is returned

  @model(af0513938b0b2d26a1f30f2b6b78305afaf8ff018dd34a1ac1e48d9dde7bc0f8)
  Scenario: ai-database/generation-retry
    Given a conditional write and an owner whose configured generation can rotate after a lost reply
    When the caller retries with the same action, step and key on the same provider
    Then a stale condition never reaches the owner and retries accept only the original generation and action

  @model(16d8ce54b506ce23e8433b1d266d59644816aa08a0755c4c1cfe2a376ca64c51)
  Scenario: ai-evaluate/sandbox-facet-binding
    Given a Counter facet and an existing STORE binding
    When an evaluation requests a Durable Object facet
    Then it needs a sandbox identity and a free binding outside the reserved names

  @model(e9d305942c5ef9d527711b02c3db4f00a9f7e8cb4da8648c53262410888979e8)
  Scenario: ai-evaluate/sandbox-outbound-authority
    Given a sandbox with an outbound policy and a host interceptor that reads a receipt
    When the sandbox submits the receipt to a requested host
    Then only an allowed request declined by the interceptor reaches upstream with its body intact

  @model(58ebf7c8878ac20b646ecff83d66994eb8a868cf32738b5d299266e31f96a344)
  Scenario: ai-experiments/challenger-score
    Given a baseline and a challenger with measured scores
    When the experiment chooses a winner
    Then the challenger wins only on a strict improvement

  @model(f0fd0076ee9a9d799c67e3457a4e02b86fb3bfccc98f9ae6dcdc58d6e7e3bf8f)
  Scenario: ai-experiments/experiment-failure-policy
    Given three candidate strategies with a fixed quality ranking and possible execution failures
    When a business compares them sequentially with a policy to stop or continue after failure
    Then only measured successes can win and no new work starts after a required stop

  @model(18f178fd90983f4e0f734eb15c7a7d3adb0a30f022b1cf12f064ef555237547e)
  Scenario: ai-functions/token-preflight
    Given a ten token budget and a completed request
    When the next request is checked against the balance
    Then the check allows an exact fit and never consumes tokens

  @model(cdbf40b02e7cd307afe093c6f3e00cb91559f345c1aa648a318d7067e9232840)
  Scenario: ai-functions/metered-execution-recovery
    Given a worker with an earlier charge runs a metered generation
    When a direct or streamed call finishes or fails before reporting usage
    Then a fresh worker sees each reported charge once and enforces the remaining allowance

  @model(73785cc7d6acd76ed4106638f2e19653479686887a17ad137f9af741f34dd382)
  Scenario: ai-primitives/resume-approved-release
    Given a paused build with an approved definition and a versioned publication operation
    When a fresh worker resumes after the provider, its terms or the approver grant may have changed
    Then only the approved version with current authority can publish and a replay reuses the completed step

  @model(cd0384bdc63bbfe64a56cf966d991e9b419bc7946bb0e308aed4f3b7e8aab526)
  Scenario: ai-primitives/selective-effect-pause
    Given Test and Live expose the same operations with separately selected releases and destinations
    When one effect is paused after discovery and the caller requests every effect with conflicting routing input
    Then discovery and invocation respect grants, only the paused binding stops and Test never reaches a live destination

  @model(143f57e574ec39dd63031c9394ef371e9a30ec30e8df74c0a37903ce4c51ecf0)
  Scenario: ai-primitives/scoped-offer-read
    Given a versioned offer visible through a direct call, an HTTP tool or an MCP tool catalog
    When an agent tries to read it after discovery with private scope overrides in its input
    Then all paths enforce current access, query only the bound scope and expose only approved fields from the pinned release

  @model(2b5b28f81f0006da02b7a3dd2090dcce661d96389a9fa1237098bde8d0edec8a)
  Scenario: ai-primitives/isolated-approval
    Given two independently scoped businesses or previews use identical review and publication IDs
    When a reviewer or an operator submits a decision and each automation tries to continue
    Then only the approved scope may proceed and a rejected or unauthorized decision cannot release work

  @model(60b17a2ba901ac2d572b0eda61866ab129da16c065a21a529c73ef720fc74a13)
  Scenario: ai-primitives/scoped-operation
    Given a selected operation and a private host binding with a revocable grant
    When an agent lists operations then invokes one after a possible grant change
    Then only the selected and currently granted operation runs and discovery reveals no private fields

  @model(b7c864bc614ee687a06edf7ccbceff4f5c8dbd42829e6db94ebcb70023c0965c)
  Scenario: ai-primitives/release-bindings
    Given a release requiring one specific operation version
    When the host resolves providers before accepting calls
    Then only one matching provider for one unambiguous declaration is valid

  @model(8d9fbfdd3dea811cae1b8d6d03b9e8131ace2c311ecbed532b4a269b9df8459f)
  Scenario: ai-props/definition-projection
    Given a generated offer with optional private input and possibly missing or mistyped fields
    When the builder projects the declared fields and checks completeness and shape
    Then zero survives, extra fields stay private and a complete but mistyped price fails validation

  @model(7e284eb4f2dac01808df6a5023ab9ce8883629612a817d0ea45359d515a9b911)
  Scenario: ai-props/line-item-quantities
    Given two generated order lines with optional numeric quantities
    When the order is validated before rendering
    Then each mistyped quantity is reported at its exact line index

  @model(1ffc84f0b3eb3bcd3bc4f15354fde426af16b2469b71351817fd658bb1ff0e96)
  Scenario: ai-providers/workers-ai-embedding-order
    Given a Workers AI binding that returns one vector per text
    When a batch is embedded using the selected model
    Then each vector stays aligned with its input including repeated texts

  @model(a8454773b90c035d059924d1473a040288004ea52cc011a7b65b0e8f2a747b4b)
  Scenario: ai-providers/failed-embedding-batch
    Given three documents and a binding that may reject one with a provider error
    When the documents are embedded together
    Then the caller gets a complete batch or the provider failure without a partial success

  @model(365ee715b4bad1733ca03a8f9a7491aa620250bbcd0cfb0e8b7c3c42dafa7404)
  Scenario: ai-tests/suite-accounting
    Given two checks that can pass fail or be skipped
    When the suite completes
    Then each check counts toward exactly one outcome and skipped checks never run

  @model(d6569eff60ef3c14ab03e4d51dc6868e515365a953810acbcf92bdfdd550935e)
  Scenario: ai-tests/verification-prerequisites
    Given a shared fixture and a scoped prerequisite for a release check
    When setup or the check itself may fail before a new suite starts
    Then failed prerequisites block dependent checks and reset isolates the next suite

  @model(da368f263b42c8f3bfba773ea5d19fb058c2f67a29af38b3a56225455e7cd66e)
  Scenario: ai-workflows/release-dependencies
    Given a release must build before verification and pass verification before publication
    When an operator adds a prerequisite to a release step
    Then only forward dependencies are accepted and rejected changes leave the graph intact

  @model(55dc25a3da63f86039090a06a47b90b0579d7f411e0e8bb39c49a918845925ae)
  Scenario: ai-workflows/bounded-step-recovery
    Given a supplier fails a bounded number of attempts before confirming a reservation
    When a run retries with exponential backoff and revisits the named step
    Then only success is reused and a separate run must obtain its own reservation

  @model(f44172ff3f7e85f3a11f40853da7c90a3f740ee363cb785ed1b150546fd5f5e6)
  Scenario: ai-workflows/review-event-replay
    Given two independent reviews of the same purchase use the same event type
    When the Cloudflare workflow entrypoint runs twice against recorded events
    Then each review has a stable distinct wait and a timeout cannot become a decision

  @model(7b1838f2d369e35f7dca2dedafcc0475ec10157973e22e379168ef64f727ed75)
  Scenario: ai-workflows/durable-review-deadline
    Given a submitted purchase has one minute for review and its Durable Object is reconstructed
    When a decision, cancellation or deadline is followed by late events and repeated alarms
    Then a delayed alarm cannot extend the deadline and the first terminal outcome clears the alarm permanently

  @model(20d6ca6d8bd0de86cd5e459fe0ca87df4b5187bc333c046998dc0ef65015f0a2)
  Scenario: @org.ai/authority/independent-approval
    Given an agent submitting a payment and one candidate checker seat
    When a consumer constructs the payment authority gate
    Then the checker must belong to this tenant, hold money authority and be distinct from the author

  @model(4beaa2c3fe1be36234163a7e17fe13257c5d9579b0669d198967e6d8a976d9ea)
  Scenario: @org.ai/authority/delivery-authority
    Given a pending delivery and its authority gate for the first order
    When a caller resolves the delivery or restores a parked approval
    Then the compiler requires both the delivery domain and the same order

  @model(d828a6aa2d1165d40e6b7af9c070f9219413a644e7738b107b33364ced7fd567)
  Scenario: autonomous-agents/release-team-routing
    Given an agent can verify and publish while a human reviewer can only verify
    When the team selects a member after the agent changes availability
    Then the best active available match wins and an unmatched request stays unassigned

  @model(0deebe2955e4bc3d92319dedb5423c8dea1ccefa2438387c29b671208af8e581)
  Scenario: autonomous-agents/delegated-authority
    Given an agent has release skills and zero or more explicit job assignments
    When the assigned roles are composed and a permission is requested
    Then only explicit grants apply and neither skills nor duplicate assignments expand authority

  @model(69c2f2699499ee8f2c453b481294f0272ba4cd6654bf57846e0997cea5cd7d37)
  Scenario: autonomous-startups/commitment-recovery
    Given a buyer orders a support answer and the organization loses the collection reply
    When assignments, release, provider certainty, payment evidence and delivery time change across restart
    Then recover the original terms with one charge or keep the obligation open and unearned

  @model(415afbfa7046226ad1b4e7a21afb5969516908ade10842371004a9a1ac39959b)
  Scenario: autonomous-startups/autonomy-provenance
    Given a delivery can involve agents, human operators, required external acts or incomplete records
    When an order is scored against its commitments and all recorded work
    Then timely autonomous operation and wholly agent execution are separate claims with explicit evidence

  @model(1239b2825b2b581d472e5102931328682f8a4afde0bb611e8f27c50b75ed3535)
  Scenario: autonomous-startups/objective-cohort
    Given a ten millisecond window ends at time twenty with one delivery and one open obligation
    When due dates move across either boundary, the threshold changes or the metric lacks observations
    Then only orders due inside the window contribute and insufficient samples stay inconclusive

  @model(090ad2b3921f31c4374cc8fe8ac93bb754d2b9338b5e5c50e55093efab797fa5)
  Scenario: autonomous-startups/offer-coverage
    Given a startup has an approved operating model with a required capability and a priced offer
    When the host binds an offer in Test or Live at a particular stage
    Then each offer must be covered exactly once, with concrete terms and a live business ready to sell in Live

  @model(90e4ae511971b437dcecb9d68299522ce0fc6f870d8c19fd4ebff410ab979f90)
  Scenario: autonomous-startups/startup-continuity
    Given a business holds a stable identity and a founder across authorized changes
    When it renames, pivots or dissolves after one or more stages of development
    Then identity survives every change and each pivot records the former name and stage in order

  @model(d920ea7144ab402b945e251f2ab99f4282c079c413ea0db0f803caf0011d98cf)
  Scenario: autonomous-startups/launch-readiness
    Given a founder can sell a product, a service, both or neither
    When the studio checks the business and staffing at each lifecycle stage
    Then commercial gates start at sellable, labor is required at running and dissolution drops both gates

  @model(1dac7247d5fd6cf03d05e21a9b51fc609674cdf088865bb63836f92611d77537)
  Scenario: autonomous-startups/startup-lifecycle
    Given a startup at any stage including dissolution
    When a founder proposes a lifecycle change
    Then each legal change names its destination and authority and only pivots carry lineage

  @model(203744d6c9210377dd861b925788257834a2a170bd8d2154b10f5011e45233f2)
  Scenario: business-as-code/franchise-applicability
    Given two startups share a company and use a reviewed inventory of internal and delegated duties
    When the fact, startup, inventory version, evidence and evaluation time vary
    Then only a current review of the same startup selects duties and delegation retains receipt checks

  @model(f63ce34c3ca9871c7d35853c7c9d4186caa3e20a4818865caad61bf3748efff5)
  Scenario: business-as-code/franchise-obligations
    Given an independent operating profile adds an applicable obligation to a complete business
    When the candidate extends, removes, reclassifies or weakens that obligation
    Then only the original scope and extensions retaining every required check and dependency pass

  @model(06f6986d0c6a30919c58623ab70d98d6c6b73661a96ea8c92e55dbc265dc8501)
  Scenario: business-as-code/franchise-execution
    Given an independent review is required between building and delivering a report
    When the review step, its action grant, inputs and independent reviewer constraints vary
    Then the workflow must execute every mandatory operation with authority and only earlier references

  @model(7f9d0989fcc8a0b1887885da4c50b0907b0def9e340a566329eb707b14388538)
  Scenario: business-as-code/franchise-terms
    Given a customer offer with explicit terms and an accountable on-time objective
    When its fulfillment route, minor-unit price and objective owner vary
    Then only a profile-linked route, exact nonnegative price and accountable team or role pass

  @model(a616c28a213485f0a3854ff9ba70bc91f8ea37a28e23ea831402b10f9c03dadd)
  Scenario: business-as-code/books-exact-balance
    Given a sale debits cash and credits revenue
    When the two amounts and the credit currency vary independently across the safe integer boundary
    Then only equal positive canonical minor units in the same currency produce exact opposing balances

  @model(b29a918b369e0aae83a974691a9823c9efe546501429c397c4e4ef791da27f7f)
  Scenario: business-as-code/books-journal-continuity
    Given one sale, its month close, the next month reversal and its settlement form four journal prefixes
    When an agent retries, changes, corrects or closes a posting directly or after JSON recovery
    Then exact retries preserve history, prior months stay locked and a reversal offsets its original exactly once

  @model(52bf328ad0e61c9fcd1ff78bbe5c9019abc196e8542f6760aacf1247fe059844)
  Scenario: business-as-code/books-settlement-evidence
    Given cash received and returned in a single month sums to zero
    When the posting, close or statement belongs to another business or individual settlement records differ
    Then close requires independent matching evidence for both legs in the trusted scope even at zero net cash

  @model(f5ea6df7d9371e5efa1b15542c588918916ca07c3965c47f78f6c52e9dbabe86)
  Scenario: business-as-code/role-qualifications
    Given a finance role requires two qualified skills and permits preparing and approving entries
    When a new or replacement occupant brings a skill set and receives explicit grants
    Then every required revision must be present and no delegation may exceed the contract

  @model(cdc9e6f78eefece8198a4530e47431c4f1def6b4eb503694f6966bb1f8d3f779)
  Scenario: business-as-code/delegated-actions
    Given a qualified occupant may prepare and approve only during the appointment
    When delegation, action, clock and prior participation vary across an identity change
    Then only granted actions in the half-open window by an independent principal can proceed

  @model(bfb59c526cbf787809922eb86127fabcb179f28b277a1a37732142310f51abec)
  Scenario: business-as-code/assignment-fencing
    Given a seat changes its occupant or one aspect of the agent implementation
    When work arrives with a current, stale, foreign or mismatched dispatch binding
    Then only the current binding can act even if the original occupant returns to the seat

  @model(19a68d5fa09075f802ac245c51aa3b545f661247a9d3524c98b755e97864fa33)
  Scenario: business-as-code/operating-dependencies
    Given two offers depend on different capabilities and one shared process
    When process evidence, one capability check and the other offer check vary independently
    Then a failure blocks dependent offers, missing evidence stays inconclusive and siblings remain independent

  @model(f65e5c5f4a0befc17253f3f81adf779a2044f7a305710a9a952f1a14a02a341d)
  Scenario: business-as-code/approval-limits
    Given an expense policy names the complete approver list at each limit and may have an unlimited final level
    When the business routes a request around each threshold in different declaration orders
    Then the smallest covering limit applies and an unknown or excessive amount stays with the highest authority

  @model(53e69445b78faa4e5c28029c1f3696bfad8a386ed9f9175b2af3576678469ed0)
  Scenario: business-as-code/founder-approvals
    Given a founder retains approvals while an operator and editor staff the startup
    When a role asks to handle, delegate, approve or act on a listing or an invoice
    Then each grant stands alone and a listing grant never extends to an invoice

  @model(3b5cd558cc54a2cf52a390e65395d504e28a125f27bdabf3cdad9f86f23dc83d)
  Scenario: business-as-code/spend-escalation
    Given finance handles spending through 2500 minor units and the owner handles larger amounts
    When the dispatcher routes a spend, publication or unconfigured task
    Then only spending above the limit escalates and unrelated rules cannot supply a fallback

  @model(afd326b1ddf3e25cc71f0f79456bbc1384cd794607ca260305b51cb280133a3d)
  Scenario: business-as-code/outcome-quote
    Given a service offers a free trial and a paid review in either catalog order
    When the invocation requests a price for its selected tier
    Then only a known tier yields a quote with the exact minor units and currency

  @model(5cb271ccc0ddf9bdbdc585cbba3f0406d844b0797ca3f1d03d293857f7108352)
  Scenario: @org.ai/config/portable-handler
    Given a typed handler shared across a builder and worker deployments
    When it imports a declaration, replaces a method or decides whether to publish
    Then every preset requires type-only imports, explicit overrides and a return path for each branch

  @model(d1f85d38808b817010e8ca95cf5f4be2bbfa45996e593fcc9f5869e57c31b86c)
  Scenario: @org.ai/config/strict-presets
    Given a TypeScript project using a shared preset
    When the project checks a lookup, a missing value or browser code
    Then all presets require safe values and only the React preset provides the DOM

  @model(a86f45a657635b0e6fa151e5875425bda86a2273d3665db357d6a6af95379467)
  Scenario: digital-objects/cdc-schema-replay
    Given three changes in every combination of v1 and a synthetic future format
    When the current reader or a test-only dual reader audits a pinned history
    Then only supported complete chains reach the pin, including exact retries in reverse order

  @model(fac01acc2f44c2ba0ea102c3e0e7b26a5ab8ebe869777c4bbb62c487df6c5ef3)
  Scenario: digital-objects/cdc-v1-wire
    Given historical create, reserve, unlink, delete and maximum sequence records
    When a writer seals each change and hands it to the stream
    Then the original row bytes, single payload column and frozen create projection survive

  @model(66980855ee7e42b9eed078abd27271d96729d635698221875bb662069e8cef98)
  Scenario: digital-objects/cdc-v1-replay
    Given two checkpoints in the original four change journal
    When a reader audits the records after the first checkpoint through the second
    Then every forward or empty interval is complete and reversed intervals are rejected

  @model(92073b623c0b33e1530b35b3465be44ded193471cc4e74e27ccd2c945a6a7a4c)
  Scenario: digital-objects/receipt-recovery
    Given a journal pinned at deletion and a page of receipts spanning a reservation
    When a recovery reader checks the page, its continuation and the reservation against the journal
    Then only matching evidence advances the cursor, even when altered evidence is checksummed again

  @model(7f3e2c3f0633efce36332d320a531459ac43da9c691c4437a96e7aa43f711098)
  Scenario: digital-objects/journal-completeness
    Given a trusted two-write head and three deliveries that can repeat, fork, cross tenants or disappear
    When a reader checks the private R2 records in arrival order
    Then only the exact two positions in either order with optional exact retries prove the head

  @model(8bf0192c3f40923aacde5e0ad510a7463f0e91f2987141db0afd00e75e75abfd)
  Scenario: digital-objects/journal-handoff
    Given a committed change, a matching or stale generation and a stream response
    When a self-hosted writer attempts delivery
    Then only current rows reach the stream and only a successful response completes the handoff

  @model(00846ce748bb7863ea3c7c18faa4854e7d3d795b6c49ea1019259f88f9d1fddd)
  Scenario: digital-products/independent-product-bindings
    Given two businesses each publish an API and a site with the same display name
    When one owner replaces or withdraws a single product identified by its complete URL
    Then the catalog and typed lookups retain all other versions and the API keeps its access settings

  @model(b38f1e67eda1bf33bbfdbb5192778a45ef3fae072ab102fbcaa53f8e64acf7f3)
  Scenario: digital-products/product-surface
    Given a listing product declares a site or API on the same domain
    When the publisher checks its type and surface settings
    Then only the declared surface with its own valid settings is recognized

  @model(9ed7de7612913278863cbc1b3d7b6d4d5fb55e8eb737c151411e10d600674d2b)
  Scenario: digital-sites/site-composition
    Given a publisher combines a home page with a separately authored page
    When the compiler checks a proposed site and its immutable page collection
    Then a string slug and a string path and title for every page are required

  @model(07848b7e23abed8727fdfe5a4e74242a902e795c7370936897a30443566edf6b)
  Scenario: digital-sites/readonly-site
    Given a typed site with a home page
    When a consumer reads the page or tries to change the published site
    Then the compiler allows reading but rejects edits to the slug, pages and route

  @model(e98faab4bbbbd1b4d0f187c7c358a33670194da0b4c0917497330280e9f80a88)
  Scenario: digital-specs/versioned-vocabulary
    Given two releases define the same human instruction with different operations
    When a feature selects one release, both, an unknown version or no version
    Then exactly one known vocabulary must bind every action and assertion before execution

  @model(724cf423c022513097b015bbe56fc9bab665466b65e9ee227a90c3312ebc384c)
  Scenario: digital-specs/approval-evidence
    Given a pinned model requires independent test and live claims
    When a publisher changes the claims or submits missing, incorrect or reordered observations
    Then changed claims are refused, missing evidence stays inconclusive and observation order carries no authority

  @model(6572654959d69340bef8ce4ca12fb6752c7c8a1cc38b2b6796c7840de7039ddd)
  Scenario: digital-specs/verdict
    Given every combination of two matching, mismatching or missing observations
    When the verifier replays both claims with a forged successful verdict
    Then any mismatch fails, otherwise missing evidence is inconclusive, and replay is unsigned

  @model(0afce902c5b789f10df4b70152217914b7ff3a78551f32dca7b0c9c375ef6a1f)
  Scenario: digital-tasks/start-authority
    Given an unclaimed or preassigned task has a schedule, worker policy and lifecycle state
    When a worker tries to start it twice while another worker also tries to start it
    Then only an eligible owner may run it and retries leave exactly one start without reopening closed work

  @model(358c38e121444115d02a1f603c7d269013324d9f00ffa640db4b1c375b80671c)
  Scenario: digital-tasks/claim-eligibility
    Given two workers know the same task ID and may both try to claim it
    When both inspect availability and submit claims together without waiting for a reply
    Then the first eligible claimant wins once and ineligible requests leave no assignment event

  @model(c629d96bfdf48f7f88231d4c16c21f81cd79a6760f551642db3b32a529271866)
  Scenario: digital-tasks/work-ownership
    Given a worker claims a prerequisite and a second claimant follows before it finishes
    When the first worker finishes or fails and another project has a similar task
    Then sequential claims retain one owner, failure blocks release and the outcome records the owner

  @model(452fb262985373dcbf34a26d933c1b6c95fe89bba6fd80c5a5565530eebdaa9a)
  Scenario: digital-tasks/review-dependencies
    Given an urgent human review blocked by two tasks and an ordinary task open to anyone
    When a worker requests the next task after a sequence of completion notices
    Then only a human can take the review and only after both prerequisites finish

  @model(428651a84ff0b84b345d09d49791fc2bd187f62b7af83c3797ae75e20771d4b1)
  Scenario: digital-tools/purchase-preflight
    Given an agent calls a paid tool whose broker may need the original request bytes
    When a purchase needs approval, lacks payment or is authorized with an optional JSON body
    Then approval gates parsing, malformed JSON stops settlement and challenges reach the caller intact

  @model(9fc2c58a81f318ac6affdaa48256e70a9d578d4eeaf810eda577d171f430d299)
  Scenario: digital-tools/paid-dispatch
    Given a paid tool requires a scoped identity and a settlement receipt
    When the caller supplies an untrusted identity in the body and a broker may deny or be missing
    Then only broker identity reaches settlement and only settled work reaches the handler

  @model(0185045829287477185dfaea1b71ac9200426b9ab1149a1832655d4497324d7d)
  Scenario: digital-tools/verb-binding
    Given two tools share an action name in one business vocabulary
    When the second tool reorders the manner roles or changes the object or recipient
    Then equivalent frames retain the first binding and conflicting frames cannot overwrite it

  @model(1b2b39fcd2436cf46190f0f6f7647e5b0614dfdec1d51dc6fd2987a1c74c0a01)
  Scenario: digital-tools/tool-discovery
    Given a registry with human, agent and shared tools
    When a worker discovers tools by audience and topic
    Then only matching tools appear in the MCP list and shared tools serve either audience

  @model(eef9ec9214d79e694ccc4b41e07d0939c7dfddc36773b7f4e323e0a8b9dc7190)
  Scenario: digital-workers/worker-recovery
    Given a worker has three retries for transient failures with a capped delay
    When delivery stalls, a required approval is missing or input validation fails
    Then only a transient failure with remaining attempts can schedule another try

  @model(67b8690d1f2b178aa9c9c7c9a942b49469973635b8eb76586c4cd22097fd0a41)
  Scenario: digital-workers/qualified-fallback
    Given a task needs research and sometimes a second skill
    When a failed worker is excluded from the candidate pool
    Then fallback requires all requested skills and remains vacant when no qualified worker is available

  @model(480dc1728e4061c8ae3d8d7c9e8ed3f6c6dfef45100c801205ac8c0b4691fa46)
  Scenario: digital-workers/handoff-lineage
    Given a coordinator opens work with an original customer and an evidence reference
    When work passes through zero or more workers and the context is serialized between steps
    Then the task and origin survive, updates retain earlier evidence and the trace identifies every handoff

  @model(90c5f6da97ab7aaf32e917990540638082f923bb19667e628e93ad7793360806)
  Scenario: digital-workers/tier-escalation
    Given a worker changing the capability tier for a task
    When the worker supplies a reason and any required authorization
    Then skipping tiers needs justification and stepping down needs explicit permission

  @model(20829d7b49e725df6c65358034adea29c9a26c5f74f758b7ffc304f71b9d7f6c)
  Scenario: @graphdl/core/definition-identity
    Given a definition with a nested offer and an ordered build plan
    When different producers serialize the same object or revise a price or step order
    Then key order never changes its identifier and each material change yields the expected SHA-256 prefix

  @model(4cefd66d09f642f4e499e35e3b6696eec21e9d6a10b4e9a66d5e3418ac813276)
  Scenario: @graphdl/core/relationship-resolution
    Given an order references a customer with an explicit or inferred inverse relationship
    When a generated graph is checked before publishing with either entity declared first
    Then missing targets fail validation and each valid inverse points back to the order without overwriting cardinality

  @model(fb9f51431cbba2c144602b981a73092b3cb9b5fa4600d939e63b462542e8a304)
  Scenario: @graphdl/core/relationship-operators
    Given a customer link with an explicit orders back reference and field modifiers
    When GraphDL parses the field declaration
    Then the arrow controls direction and matching while modifiers preserve cardinality and indexing

  @model(d535c9caca427c47c1fd470e22501651bf9f0d4f18117f56f6a0815272aaa0cb)
  Scenario: human-in-the-loop/approval-finality
    Given an approval request that may be claimed or already timed out
    When a reviewer submits a decision and then tries to reverse it
    Then only a claimed active request accepts a decision and the first decision stands

  @model(c0cbbfc6ad940f002bf3c5617334961c9101fd9946af7da9e42023b0742fa7f6)
  Scenario: human-in-the-loop/review-queue-finality
    Given a reviewer has claimed requests in multiple businesses and studios
    When a decision or handoff is followed by another terminal action on one request
    Then the first action stands and only its assignee sees it in the matching scoped list

  @model(3f67feb32b8bd937b9a62834637a2e64d4af72e83a4212143b761e9979f0b54e)
  Scenario: hypothesis-evidence/evidence-history
    Given a recorded founding hypothesis, experiment, evidence list or stage decision
    When a consumer reads a fact or tries to revise it in place
    Then the typed consumer may read the record and cannot overwrite its evidence or decision

  @model(a3f87b8de7be584594a12d2876c36491bce2dc95c1987f2d03a95ac32efe749f)
  Scenario: hypothesis-evidence/stage-gate-declaration
    Given a founder records the decision on a launch hypothesis
    When a TypeScript consumer declares the stage gate
    Then the gate requires a hypothesis reference and an explicit boolean decision

  @model(1783c90ce1bc425096a7da261fcd14f9a14586ee7d99d7783bfcb98889b8b21e)
  Scenario: language-models/context-tier-cost
    Given one Gemini 3.1 Pro request with a thousand output tokens
    When the local price table quotes the standard or batch tier
    Then both rates change at 200000 input tokens and negative counts are rejected

  @model(cfd17d0614ae13b84b041c4b2c4a277ef9dfefbc1e908e5e4035d55e86bd6aff)
  Scenario: language-models/explicit-provider-pricing
    Given one million input tokens including any cache hits and one thousand output tokens
    When a business requests pricing for a specific provider model and service tier
    Then unsupported combinations are rejected and cached inputs are counted only once

  @model(d6bebefc31962880901da44d24263adebf1e899e36a2fee9f510283e5cad5f20)
  Scenario: org.ai/broker-gated-effect
    Given a resolved session and a handler requiring the business scope plus either publishing grant
    When the broker checks the session and the wrapped handler receives a request
    Then insufficient, frozen or incompletely scoped sessions cannot run the effect

  @model(d57ff53f8dfbc80166f2fc03ff6e878f1e2729264fa4ccc2b2b7276afcad0a61)
  Scenario: org.ai/broker-denial
    Given every broker denial reason without a custom response
    When the identity facade renders the default HTTP denial
    Then missing authentication returns 401, throttling 429 and other denials 403

  @model(a22faa67ff95f0956a1f72578136ec5faf23ffbb1938b3713cb9bcee59743cb9)
  Scenario: services-as-software/service-delivery
    Given an order may require clarification, quality review or a dispute decision
    When a worker proposes the next state before or after delivery
    Then delivery requires review, disputes require a human decision, an expired review reopens the dispute and failures cannot become deliveries

  @model(85a4335caf936e272b4beda7a7e8e2ea70f2be11354a14fc9c5ab980bd9d6db3)
  Scenario: services-as-software/service-handoff
    Given a delivery plan may bind an automatic review and can escalate to a human
    When the service author adds a routing instruction before or after a valid instruction
    Then every route must name a bound function or recognized handoff even if earlier routes are valid

  @model(2df16bb32c5df817e95483db382b41e9b6bff0ee1b7f3da063c973788e6b269b)
  Scenario: services-as-software/service-verification-scope
    Given a verified service requires reviewer signoff and read access only
    When a publisher edits its description, permissions or signoff requirement
    Then changing permissions or signoff invalidates verification even alongside a copy edit

  @model(ab2d65156917ca040aeb9250136767753f8871b27bf1553b8fe9f170bb0f2fcb)
  Scenario: services-as-software/independent-delivery-evidence
    Given a delivery requires controller and reviewer signoff plus evidence from the named verifier
    When a seller submits signatures and verification results for acceptance
    Then duplicate roles and seller evidence cannot replace a missing approval or independent proof

  @model(bb2b54022451a36189c934cf02cf17ded0126aa00949257438257040d52f9384)
  Scenario: @org.ai/types/integration-binding
    Given an integration for an agent with either a reference or an inline credential
    When its configuration and capability list are decoded
    Then only a reference object or an omitted credential and a supported lifecycle state are accepted

  @model(84437c06a41358853dd2f11eaf62a514e3850f6669c4a8f63e0bae942dfb8f34)
  Scenario: @org.ai/types/exact-capability
    Given one capability for a specific business and deployment environment
    When a worker presents one grant or no grants
    Then the typed capability is valid and membership requires an exact match

  @model(688486e1995de0176c1ac1fb9ef0a3b3ad81ff1e861eb32eedcb273ba208bd32)
  Scenario: @org.ai/types/portfolio-progress
    Given two startup goals with measured progress and independent allocation weights
    When the portfolio aggregates their progress
    Then zero allocation contributes nothing and weight changes never change individual readings

  @model(680694aa9e3580c1c54ee49f37755e2ead485886f0696e08f54f8585bc04ed11)
  Scenario: @org.ai/types/worker-identities
    Given a worker record with an identity, status and optional agent settings
    When the worker, agent and human schemas validate the record
    Then only recognized workers qualify and agents also need a model and autonomy flag

  @model(c575608053a5bad7d8694e6cef8ab886fc37229175d1c4156c3a563a199c91d5)
  Scenario: worklists/assignment-and-pool
    Given one task has a tenant, a current assignment and a readiness condition
    When a human or agent reads their worklist alongside a second tenant with the same task ID
    Then the worker sees their outstanding assignment or eligible pool work only in their tenant
