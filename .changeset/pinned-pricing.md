---
"business-as-code": minor
---

Pin catalog selection and policy-based prices to the accepted terms on a purchase receipt. `selectCatalog` distinguishes a partial read from a withdrawal and preserves local prices. `decidePrice` applies a target margin, floor and rounding in exact minor units and holds when the cost basis is missing or expired. A later price or trial never changes an accepted order, and receipts disclose no costs.
