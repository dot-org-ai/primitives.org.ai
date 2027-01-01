@vocabulary(finite:1)
Feature: Primitive contracts

  @model(219b1f4a9b88916a635c672fcb164b5c06cbcc338a0d10584b21cc21a2bc98b5)
  Scenario: digital-objects/owner-progress
    Given every reachable state of an owner with one retriable write and independent acknowledgements
    When the owner receives a write, delivery, audit, publication, combined acknowledgement or fence
    Then only both proofs release the write, fencing requires no pending work and retirement is permanent

  @model(0fbd1d333e8de2a6cbea2c136bd2bd5ef933ce07515db205fe4e00899b1d12d5)
  Scenario: digital-objects/atomic-retry
    Given a two-step action adding a link and updating the same record
    When a failed action is corrected and a committed action is retried after losing its response
    Then both steps roll back together or commit once and only session changes preserve the receipts

  @model(7c6295ada511a6cabd4ae5953ee8b442331185b6ac307130c80e3fef010f6014)
  Scenario: digital-objects/owner-grant
    Given a durable owner with two writes and an independently acknowledged checkpoint
    When a read, replay, new write or acknowledgement arrives with a changed route or checkpoint
    Then only the original route with a matching current or historical checkpoint permits access

  @model(a1e6aaac324a72498d8f8536ae39b58b0c3631c5efc1f24446d973621e9b570d)
  Scenario: digital-objects/owner-backlog
    Given three delivered positions with independently lagging audit and publication
    When both proofs arrive in either order followed by stale acknowledgements and a fence request
    Then the slower proof determines outstanding work and only an empty backlog permits retirement

  @model(30d66bfadb335e7d8842dcd62a324cbe128e6e61755da1cf344d1b117c9d829c)
  Scenario: digital-objects/effect-recovery
    Given one reserved Action whose process stopped before, during or after an outside provider call
    When a new process retries under a new release, with other arguments, with a fresh key or after a revoked grant
    Then the key has one effect, one outcome and one settlement, and an ambiguous call that cannot be repeated waits for evidence

  @model(3bef3c6cbfa4fb5ee18747e20478e0360d045010a5cc2fda6e05a12d2ff7a6e7)
  Scenario: ai-primitives/lost-owner-reply
    Given one workflow step writes an order, event, meter and audit entry in one SQLite owner
    When the process restarts after rollback or a lost reply and the workflow retries with fresh authority
    Then all four records commit once, only the same authorized intent recovers its receipts and later writes survive

  @model(5ca278f25f7141e3e5f030389a8db372ed1e170a19b990f4d58a77fe16ee6623)
  Scenario: digital-tasks/provider-outcome
    Given a generated result is required before automated work can proceed
    When workers race to run the same task with a missing, failing, empty or successful provider
    Then only one worker can call the provider and only a real result releases dependent work

  @model(0d1a08bff12210c9337e9b1dd09e6717502a55633752091532f70cc537ce2871)
  Scenario: digital-tasks/persisted-retry
    Given a failed task with a retry count and an optional retry limit
    When one or two workers request another attempt and the task owner restarts
    Then at most one retry consumes the failure, exhausted tasks retain their evidence and accepted retries clear attempt data
