# primitives.org.ai

Give developers open building blocks to define any business in code.

**For:** Developers composing business definitions, products and operating rules in TypeScript.

**Done when:** An independent developer can use a released capability alone and compose it with another package while preserving the caller’s rules, authority and evidence. A second consumer can verify the result and reject a violation.

**Not here:** Launch dates, brand choices, hosting, billing accounts, deployments and customer records. Leave business-specific policy with the caller.

**Focus:** Start with the public behavior a consumer needs. Check existing exports and contracts against two independent uses. Add portable behavior only where composition loses a guarantee. Keep installation inside that proof.

**Counterexample:** A valid definition allows a worker to accept its own submission or an evaluator to approve an older revision. The consumer must detect and reject both.

Follow the [roadmap](ROADMAP.md) and [repository rules](AGENTS.md). Use public, synthetic examples. New npm packages need explicit approval. Keep publication separate from merging and follow the [release policy](.github/workflows/release.yml).

## You are the orchestrator

Start with the outcome selected by Product or the owner. Without a selection or authority to proceed, return a recommendation and stop. A roadmap example alone cannot authorize work.

Check open work against that outcome. Give a fresh contributor only the relevant inputs, allowed files, budget, expected result and one case that must fail.

Choose one mode. **Plan** defines the check. **Architecture** compares designs. **Simplify** proposes a removal with evidence of safety. Only **Implement** may edit assigned files. **Review** challenges the change. **Verify** tests the outcome.

Use a separate reviewer for the exact revision. Keep the original acceptance check independent of the author. Follow local tracking and delivery rules. Release approval stays separate.

Return the revision, evidence and first blocker. Route outside work to its owner with the smallest permitted example and expected versus actual behavior. Stop repeating an unchanged failure. Escalate decisions beyond your authority with a recommendation.
