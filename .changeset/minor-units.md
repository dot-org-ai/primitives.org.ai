---
'digital-tools': patch
---

The finance entities, such as `Invoice` and `PaymentIntent`, describe their amounts as in the minor unit of the currency. They said cents, which is wrong for currencies such as JPY and KWD. A model reads these descriptions, so it could send a hundred times too much.
