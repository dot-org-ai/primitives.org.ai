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

  @model(16d8ce54b506ce23e8433b1d266d59644816aa08a0755c4c1cfe2a376ca64c51)
  Scenario: ai-evaluate/sandbox-facet-binding
    Given a Counter facet and an existing STORE binding
    When an evaluation requests a Durable Object facet
    Then it needs a sandbox identity and a free binding outside the reserved names

  @model(58ebf7c8878ac20b646ecff83d66994eb8a868cf32738b5d299266e31f96a344)
  Scenario: ai-experiments/challenger-score
    Given a baseline and a challenger with measured scores
    When the experiment chooses a winner
    Then the challenger wins only on a strict improvement

  @model(18f178fd90983f4e0f734eb15c7a7d3adb0a30f022b1cf12f064ef555237547e)
  Scenario: ai-functions/token-preflight
    Given a ten token budget and a completed request
    When the next request is checked against the balance
    Then the check allows an exact fit and never consumes tokens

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

  @model(365ee715b4bad1733ca03a8f9a7491aa620250bbcd0cfb0e8b7c3c42dafa7404)
  Scenario: ai-tests/suite-accounting
    Given two checks that can pass fail or be skipped
    When the suite completes
    Then each check counts toward exactly one outcome and skipped checks never run

  @model(da368f263b42c8f3bfba773ea5d19fb058c2f67a29af38b3a56225455e7cd66e)
  Scenario: ai-workflows/release-dependencies
    Given a release must build before verification and pass verification before publication
    When an operator adds a prerequisite to a release step
    Then only forward dependencies are accepted and rejected changes leave the graph intact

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

  @model(1dac7247d5fd6cf03d05e21a9b51fc609674cdf088865bb63836f92611d77537)
  Scenario: autonomous-startups/startup-lifecycle
    Given a startup at any stage including dissolution
    When a founder proposes a lifecycle change
    Then each legal change names its destination and authority and only pivots carry lineage

  @model(afd326b1ddf3e25cc71f0f79456bbc1384cd794607ca260305b51cb280133a3d)
  Scenario: business-as-code/outcome-quote
    Given a service offers a free trial and a paid review in either catalog order
    When the invocation requests a price for its selected tier
    Then only a known tier yields a quote with the exact minor units and currency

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

  @model(b38f1e67eda1bf33bbfdbb5192778a45ef3fae072ab102fbcaa53f8e64acf7f3)
  Scenario: digital-products/product-surface
    Given a listing product declares a site or API on the same domain
    When the publisher checks its type and surface settings
    Then only the declared surface with its own valid settings is recognized

  @model(07848b7e23abed8727fdfe5a4e74242a902e795c7370936897a30443566edf6b)
  Scenario: digital-sites/readonly-site
    Given a typed site with a home page
    When a consumer reads the page or tries to change the published site
    Then the compiler allows reading but rejects edits to the slug, pages and route

  @model(6572654959d69340bef8ce4ca12fb6752c7c8a1cc38b2b6796c7840de7039ddd)
  Scenario: digital-specs/verdict
    Given every combination of two matching, mismatching or missing observations
    When the verifier replays both claims with a forged successful verdict
    Then any mismatch fails, otherwise missing evidence is inconclusive, and replay is unsigned

  @model(452fb262985373dcbf34a26d933c1b6c95fe89bba6fd80c5a5565530eebdaa9a)
  Scenario: digital-tasks/review-dependencies
    Given an urgent human review blocked by two tasks and an ordinary task open to anyone
    When a worker requests the next task after a sequence of completion notices
    Then only a human can take the review and only after both prerequisites finish

  @model(1b2b39fcd2436cf46190f0f6f7647e5b0614dfdec1d51dc6fd2987a1c74c0a01)
  Scenario: digital-tools/tool-discovery
    Given a registry with human, agent and shared tools
    When a worker discovers tools by audience and topic
    Then only matching tools appear in the MCP list and shared tools serve either audience

  @model(90c5f6da97ab7aaf32e917990540638082f923bb19667e628e93ad7793360806)
  Scenario: digital-workers/tier-escalation
    Given a worker changing the capability tier for a task
    When the worker supplies a reason and any required authorization
    Then skipping tiers needs justification and stepping down needs explicit permission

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

  @model(d57ff53f8dfbc80166f2fc03ff6e878f1e2729264fa4ccc2b2b7276afcad0a61)
  Scenario: org.ai/broker-denial
    Given every broker denial reason without a custom response
    When the identity facade renders the default HTTP denial
    Then missing authentication returns 401, throttling 429 and other denials 403

  @model(2df16bb32c5df817e95483db382b41e9b6bff0ee1b7f3da063c973788e6b269b)
  Scenario: services-as-software/service-verification-scope
    Given a verified service requires reviewer signoff and read access only
    When a publisher edits its description, permissions or signoff requirement
    Then changing permissions or signoff invalidates verification even alongside a copy edit

  @model(680694aa9e3580c1c54ee49f37755e2ead485886f0696e08f54f8585bc04ed11)
  Scenario: @org.ai/types/worker-identities
    Given a worker record with an identity, status and optional agent settings
    When the worker, agent and human schemas validate the record
    Then only recognized workers qualify and agents also need a model and autonomy flag
