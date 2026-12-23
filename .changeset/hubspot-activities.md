---
'digital-tools': minor
---

`logActivity()` and `listActivities()` of HubSpot use the calls, emails, meetings, notes and tasks of HubSpot. They used an object `engagements`, which the documentation of HubSpot does not have.

- **Breaking:** the access token needs the scopes of these five objects, or `listActivities()` throws. For the text of an email, HubSpot also asks for `sales-email-read`.
- **Breaking:** `logActivity()` needs a `dueDate` for a task, because HubSpot requires one. For the other types, it refuses a `dueDate`.
- **Breaking:** the results have no `completedAt`, because HubSpot documents no such property.
- `logActivity()` keeps the `body` of a call, a meeting and a task. It dropped it. A note has no subject at HubSpot, so your `subject` becomes the first line of its text.
- `logActivity()` links the activity to the contact in the same request. When the link failed before, the activity stayed without a contact and only a warning was logged.
- `listActivities()` gives all activities, also when there are several pages, and throws if it cannot read one. It left such an activity out.
