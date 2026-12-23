---
'digital-tools': minor
---

Google Calendar refuses the conference types `zoom` and `teams`, which it cannot create. It made a Google Meet instead. `updateEvent()` adds a Google Meet if you ask for one; it ignored `conferenceData` before.

Zendesk gets `customFields` as the list that its API takes. The keys are the numeric IDs of the fields, and another key is refused.
