---
'digital-tools': minor
---

A provider sends no value in place of one that you did not give:

- **Breaking:** `createEvent()` of Cal.com throws before the request if there are no `attendees`. It booked for `guest@example.com`. It now also sends the attendees after the first, as guests.
- `track()` and `page()` of Mixpanel send an event without `userId` and `anonymousId` as an event of no user. They sent the user `unknown`, which Mixpanel does not allow.
- `createProduct()` of Shopify leaves the vendor to Shopify. It sent `Default`.
- **Breaking:** `createInvoice()` of Stripe throws before the request without a `currency`. It billed in US dollars.
- `createEvent()` of Cal.com sends the address of the first attendee as their name. It sent the `summary` as the name.

A result has no value that the service did not give, so these fields are now optional in the types:

- **Breaking:** `paymentMethod` of a payment. Stripe returned `unknown`.
- **Breaking:** `createdAt` of a CRM contact, deal and activity, and `updatedAt` of a contact and deal. HubSpot returned the time of the call.
- **Breaking:** `hostId` of a meeting. Jitsi returned `default-host` if you configured none, and Teams and Google Meet an empty text if the service named none.
- **Breaking:** `timeZone` of a calendar. Cal.com returned `UTC`.
