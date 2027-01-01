---
'digital-tools': patch
---

`getCustomer()` of Stripe returns `null` for a deleted customer. It returned a customer without a name and with an invalid date.
