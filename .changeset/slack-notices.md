---
'digital-workers': minor
---

**Security fix:** text from a person can no longer notify a whole Slack channel through a notice.

- With `notifyRequestor`, the notes of a decision are escaped, as answers are. Before, `<!channel>` in the notes of a reply notified everyone in `notifyChannel`. A link that a person wrote as `<https://…|text>` now shows as typed.
- The notice repeats the request without `<!channel>`, `<!here>`, `<!everyone>` and group mentions, which show as text. Links and other formatting stay.
- The same mentions show as text in the `context` of an approval and the `metadata` of a notification.

**A mention of one person still works in these places.** `<@U1>` in the repeated request, the `context` or the `metadata` notifies that person. In notes and answers it shows as text.

The text of a request, question or notification that your code sends may still hold them. Escape `&`, `<` and `>` in it if a person wrote part of it.

A notice is now at most 3000 characters, the limit of Slack, with "…" where the request, the notes or the answer were cut. Before, a long one was refused by Slack and lost without an error. When a notice cannot be delivered, the decision still counts, and both the result of `handleWebhook()` and the data of `onComplete` say why in the new optional `noticeError`. That includes a `notifyChannel` without a Slack transport.
