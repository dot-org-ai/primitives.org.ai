---
'digital-tools': patch
---

`createPayment()` of Stripe says that it needs a currency if you give none. It threw `Cannot read properties of undefined`. The provider sends the code of a currency in lower case, as Stripe asks.
