@vocabulary(finite:1)
Feature: Primitive contracts

  @model(b95b39f0bcef618ca0fc9b74291666fd6474277799c2b35af09bf19f1c2758c0)
  Scenario: support/confirmation-log
    Given one answer with a stable confirmation ID
    When the customer confirmation arrives zero, one or two times
    Then at most one confirmation is recorded for the answer

  @model(b95b4c613b06495d1e2c8f6f11503f3e9ffd72cfd2579a9dd7a0a88f89f540db)
  Scenario: support/customer-authority
    Given a customer, support agent or reviewer
    When the participant asks to answer or confirm a ticket
    Then staff can answer but only the customer can confirm

  @model(5fdca652b13d5f7b556a383417fd2c78a0fb64e944dd9b03193c8358bfa15a13)
  Scenario: support/specialist-review
    Given a support team containing people and agents
    When a team member asks for the next routine or escalated ticket
    Then a ticket awaiting specialist review goes only to a human

  @model(f366e18f78ed37caabb6c47b355860b288b71511debc29ea59d53efb9ca07fad)
  Scenario: support/reopen-window
    Given a seven day resolution guarantee
    When a problem recurs near the end of the window
    Then the seventh day counts and the eighth day falls outside the guarantee

  @model(966f151cb6a4020dbc7745c9e69c120d2e23784b08f6451b53bfd2445b2c98ec)
  Scenario: support/review-first
    Given an answer in preparation, review or delivery
    When a worker tries to deliver the answer or record acceptance
    Then delivery follows review and acceptance follows delivery

  @model(2ea0683cb2484b5b73a027ada84d5f45734f3a8a000cc521f9f86001ecda3254)
  Scenario: support/confirm-answer
    Given a confirmation endpoint bound to the customer’s ticket
    When a participant names that ticket or a different one
    Then only a customer confirming the bound ticket produces a receipt

  @model(95aaeb590c25c520ed9e8182a8be00fbd4031614f0299be365e5e9aa74a3624b)
  Scenario: support/late-notice
    Given a confirmed answer and a possible reopening notice
    When the workflow checks the guarantee on days six, seven and eight
    Then new evidence affects the next decision according to the day the issue actually recurred

  @model(651bfd6489e246686a9ca52688a4734980b1b902690fb37690a2d1597c39b6af)
  Scenario: support/acceptance
    Given a proposed answer and a participant requesting acceptance
    When the service combines delivery state and confirmation authority
    Then a confirmation cannot precede delivery or come from the answering team

  @model(0c2b7e0b727328b9e44a96a2cb8e9115ff4df891163c8ce05f27f4ec19151fc7)
  Scenario: support/durable-credit
    Given a ticket handled by an agent with or without human help
    When confirmations and reopening notices are replayed through days six, seven and eight
    Then only an unassisted confirmed answer earns credit after seven days without a qualifying reopening
