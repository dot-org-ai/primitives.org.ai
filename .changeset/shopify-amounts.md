---
'digital-tools': minor
---

Shopify, by its documentation of version `2026-10`:

- **Breaking:** `price` of a product, `subtotal`, `tax`, `shipping` and `total` of an order, and `totalSpent` and `ordersCount` of a customer are missing if Shopify does not give them. They were 0. They are optional in the types.
