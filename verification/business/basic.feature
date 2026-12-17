@vocabulary(finite:1)
Feature: Primitive contracts

  @model(6d9dcc4f9b9ec76b317350dad8ab062f636db98c593cdeb678b1748956b0ae85)
  Scenario: basic/customer-fee
    Given the customer accepted 99 cents for support before the current quote changed
    When a confirmation can repeat and the issue can recur
    Then the ledger charges the accepted cents exactly once on confirmation regardless of agent credit
