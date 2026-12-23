---
'digital-tools': minor
---

These providers send no value in place of one that you did not give:

- **Breaking:** `createEvent()` of Cal.com throws before the request if there are no `attendees`. It booked for `guest@example.com`. It now also sends the attendees after the first, as guests.
- `track()` and `page()` of Mixpanel send an event without `userId` and `anonymousId` as an event of no user. They sent the user `unknown`, which Mixpanel does not allow.
- `createProduct()` of Shopify leaves the vendor to Shopify. It sent `Default`.
- **Breaking:** `createInvoice()` of Stripe throws before the request without a `currency`, and the type needs one. It billed in US dollars.
- `createEvent()` of Cal.com sends the address of the first attendee as their name. It sent the `summary` as the name.
- **Breaking:** `logActivity()` of HubSpot throws for a missing or unknown `type`. It stored a note.
- Google Meet sends a time zone only if you give one or the meeting has one. It sent `UTC`.

These results no longer have a value that the service did not give, so the fields are now optional in the types:

- **Breaking:** `paymentMethod` of a payment. Stripe returned `unknown`.
- **Breaking:** `createdAt` of a CRM contact, deal and activity, and `updatedAt` of a contact and deal. HubSpot returned the time of the call.
- **Breaking:** `hostId` of a meeting. Jitsi returned `default-host` if you configured none, and Teams and Google Meet an empty text if the service named none.
- **Breaking:** `type` of a CRM activity. HubSpot returned `note`.
- **Breaking:** `timeZone` of a calendar. Cal.com returned `UTC`.
- **Breaking:** `currency` of an order. Shopify returned `USD`.
- **Breaking:** `lastModified` of a file. S3 returned the time of the call, and always did for `upload()` and for folders.
- **Breaking:** `createdAt` of a comment on a ticket, and `createdAt` and `updatedAt` of a report. Zendesk and Mixpanel returned the time of the call.

A date that is empty at the service is now missing in the result:

- `dueDate` and `paidAt` of a Stripe invoice were in 1970, so a draft looked paid. `tax` was 0.
- `closeDate`, `wonAt` and `lostAt` of a HubSpot deal were in 1970, so an open deal looked won and lost. So were `dueDate` and `completedAt` of an activity. `value` and `probability` of a deal were `NaN`.
- `startTime` of a Zoom meeting was in 1970. `leaveTime` of a participant, and `solvedAt` of a Zendesk ticket, were no valid date.
