---
'digital-workers': minor
---

`approve.any()` returns `approvals`, with what each approver answered so far. Several people can have a request, each with its own `requestId`, and all but one were lost.

`approve.all()` no longer throws when one approver cannot be asked, for example without a contact, while others already have the request. That approver has `pending: { sent: false, reason }` in `approvals`, and `notes` name them. It still throws when every request fails.

**Breaking:** `approve.all()` throws without any approver. It returned `approved: true`.
