---
'digital-tools': minor
---

**Breaking:** the Stripe provider converts an amount by its currency, in both directions: payments, refunds, invoices, their lines and the balance of a customer. It multiplied and divided by 100 for every currency.

- Currencies without decimals, such as JPY, KRW and VND, are sent as they are. A payment of 500 JPY charged 50,000 JPY.
- Currencies with three decimals (BHD, JOD, KWD, OMR and TND) are multiplied by 1000. A payment of 5 KWD charged 0.5 KWD.
- ISK and UGX are still multiplied by 100, as Stripe requires.

If you corrected the amounts for these currencies yourself, remove the correction.

`refundPayment()` with an amount first reads the payment, to know its currency. A customer without a currency has no `balance`, unless it is 0.
