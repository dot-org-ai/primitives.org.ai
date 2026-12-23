# Poster pickup under draft 0.1

[The declaration](poster-pickup.mdx) distinguishes a ready print job from a pickup
receipt. The steps order the work. The final checks belong to `Poster.fulfill`,
so changing how the shop prints leaves the pickup requirement in place.

## Limits

- Named checks describe the intended evidence. The language cannot bind step
  outputs to inputs, compare receipt fields with an order or establish who
  witnessed the handoff. A true flag alone cannot prove a match.
- Holding an order, refusing collection and replaying a receipt remain prose.
  The zero count names the expected effect of retries without defining how to
  count, prevent or attribute duplicate effects.
- The brief gives a unit of sale without an amount. An offer requires a price.
  The terms and the shop-only restriction remain prose. Listing the steps
  neither grants permission nor establishes which operations buyers can call.

## Original brief

SHA-256 of the fenced text including the final newline

`6b3a05c418ae376c6c17c2d80c9700fb215faeeac6c8ebd6f2572a5463c047d8`

```text
Held-out Product acceptance brief

A neighborhood print shop sells a single physical poster for pickup. Its buyer supplies a print-ready file and names the person allowed to collect the poster. The shop offers a single purchase, priced per poster. Neither uploading the file nor accepting the order is fulfillment.

The service uses an internal printing step and an authorized handoff at the shop. The shop can print once and keep the order ready for collection. Delivery succeeds only on a pickup receipt tying this order, the approved file revision and the authorized collector to that handoff. A receipt for a different revision or an unauthorized collector cannot close the order. Replaying a successful collection must not create another print, handoff or charge.

Composition trap. A completed print job is necessary and insufficient. Reuse the printing capability without selling it separately or granting the buyer permission to operate the printer. The final pickup guarantee belongs to the combined Product, including after a change of printing method.

Assess whether the frozen authoring language lets an author state the result, conditions, terms and evidence once, explain the dependencies and the refusal, and express the difference between ready and delivered without a Product-specific runtime extension. Report any ambiguity or escape to prose.
```
