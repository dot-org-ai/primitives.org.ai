@vocabulary(finite:1)
Feature: Primitive contracts

  @model(bdec8248d2efa8ab98aab8488df2b6e7d1e7e6d6f173a7defb2a117a5e88ea47)
  Scenario: plus/customer-fee
    Given the customer accepted 199 cents for support before the current quote changed
    When a confirmation can repeat and the issue can recur
    Then the ledger charges the accepted cents exactly once on confirmation regardless of agent credit
