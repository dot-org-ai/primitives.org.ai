---
'digital-tools': minor
---

The Cal.com provider uses version 2 of the API. Cal.com shut down version 1 on April 8, 2026, so no call of the provider worked. Your API key stays the same. If you set `baseUrl`, it must now end in `/v2`.

- **Breaking:** `updateEvent()` only moves a booking. It needs `start` and `end`, refuses `summary` and `description`, and returns the new booking, which has another `id`.
- **Breaking:** `findAvailability()` throws, as version 2 gives no busy times for an event type.
- **Breaking:** `listCalendars()`, `getCalendar()`, `listEvents()` and `getEvent()` throw if Cal.com refuses the request. They returned an empty list or `null`. For an id that does not exist, `getCalendar()` and `getEvent()` still return `null`.
- **Breaking:** `listCalendars()` refuses a `cursor`, as Cal.com returns all event types at once. `primary` is always `false`.
- `createEvent()` and `updateEvent()` read the event type first, and throw before they book if it does not allow the time between `start` and `end`.
- `createEvent()` sends the `summary` and the `description` in the title and notes fields of the event type. Cal.com decides the title of the booking, so read `summary` from the result.
- `listEvents()` returns a `nextCursor`. A booking that waits for a confirmation is `tentative`, and one that was rejected is `cancelled`.
- `htmlLink` is only there without a `baseUrl` of your own.
