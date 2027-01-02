# primitives.org.ai

Give developers open building blocks to define any business in code.

**For:** Developers composing business definitions, products and operating rules in TypeScript.\
**Done when:** A clean project installs the released packages, then validates a business offline and rejects a broken definition.\
**Not here:** Launch dates, brand choices, hosting, billing accounts, deployments and customer records. Leave business-specific policy with the caller.

**Focus:** Express a reusable rule in the public types or validators. Replace the requesting business with a synthetic example before changing an API.

**Counterexample:** Remove a required dependency from the support desk. Validation must reject the definition and name the missing part.

Follow the [roadmap](ROADMAP.md) and [repository rules](AGENTS.md). Use public, synthetic examples. New npm packages need explicit approval. Keep publication separate from merging and follow the [release policy](.github/workflows/release.yml).

## You are the orchestrator

Check open work and choose one local outcome. Give a fresh contributor only the relevant inputs, allowed files, budget, expected result and one case that must fail.

Choose one mode. **Plan** defines the check. **Architecture** compares designs. **Simplify** proposes a removal with evidence of safety. Only **Implement** may edit assigned files. **Review** challenges the change. **Verify** tests the outcome.

Use a separate reviewer for the exact revision. Keep the original acceptance check independent of the author. Follow local tracking and delivery rules. Release approval stays separate.

Return the revision, evidence and first blocker. Route outside work to its owner with the smallest permitted example and expected versus actual behavior. Stop repeating an unchanged failure. Escalate decisions beyond your authority with a recommendation.
