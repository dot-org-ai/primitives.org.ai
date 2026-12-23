---
'digital-tools': minor
---

`updateTicket()` of the Zendesk provider refuses a new `description`. Zendesk cannot change it, and the provider sent the text to the customer as a public comment instead. Use `addTicketComment()` for a comment.
