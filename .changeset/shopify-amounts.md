---
'digital-tools': minor
---

Shopify, by its documentation of version `2026-10`:

- **Breaking:** `price` of a product, `subtotal`, `tax`, `shipping` and `total` of an order, and `totalSpent` and `ordersCount` of a customer are missing if Shopify does not give them. They were 0. They are optional in the types.
- **Breaking:** `createProduct()` throws if you give `inventory`, also in `variants`. Shopify ignores it, so the product had no stock and nothing said so. Create the product, then call `updateInventory()` for each variant.
