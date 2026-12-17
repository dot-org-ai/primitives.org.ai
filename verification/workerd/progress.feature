@vocabulary(finite:1)
Feature: Primitive contracts

  @model(219b1f4a9b88916a635c672fcb164b5c06cbcc338a0d10584b21cc21a2bc98b5)
  Scenario: digital-objects/owner-progress
    Given every reachable state of an owner with one retriable write and independent acknowledgements
    When the owner receives a write, delivery, audit, publication, combined acknowledgement or fence
    Then only both proofs release the write, fencing requires no pending work and retirement is permanent
