---
'digital-tools': minor
---

A provider sends no value in place of one that you did not give:

- **Breaking:** `createEvent()` of Cal.com throws before the request if there are no `attendees`. It booked for `guest@example.com`. It now also sends the attendees after the first, as guests.
- `track()` and `page()` of Mixpanel send an event without `userId` and `anonymousId` as an event of no user. They sent the user `unknown`, so that all these events belonged to one person.
- `createProduct()` of Shopify leaves the vendor to Shopify, which takes the name of the shop. It sent `Default`.
