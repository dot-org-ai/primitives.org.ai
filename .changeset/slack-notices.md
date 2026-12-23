---
'digital-workers': minor
---

**Security fix:** text from a person can no longer notify a whole Slack channel through a notice.

- With `notifyRequestor`, the notes of a decision are escaped, as answers are. Before, `<!channel>` in the notes of a reply notified everyone in `notifyChannel`. A link that a person wrote as `<https://…|text>` now shows as typed.
- The notice repeats the request without `<!channel>`, `<!here>`, `<!everyone>` and group mentions, which show as text. Links and other formatting stay.
- The same mentions show as text in the `context` of an approval and the `metadata` of a notification.

The text of a request, question or notification that your code sends may still hold them. Escape `&`, `<` and `>` in it if a person wrote part of it.
