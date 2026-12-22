---
"digital-workers": minor
---

**Security fix:** a Slack click now counts only when the person who clicked was asked. `HumanRequestProcessor` recorded a decision by anyone who could see the message.

- Requests have a new `responders` list of Slack user IDs or email addresses. It defaults to the target when that is one Slack user or email address.
- `submitRequest()` refuses to send an approval to a Slack channel without `responders`, because nobody could decide it. **Add `responders` to existing channel approvals.** Channel approvals that were stored without it can no longer be decided, so send them again.
- An `approval_response` to a Slack request must name one of them in `respondedBy`. Any other response leaves the request pending and returns the reason.
- The new `handleSlackWebhook()` verifies Slack's signature and records the click.
- `responders` also lets named people answer a request that was emailed to a group address. `submitRequest()` refuses an email approval or question to several addresses without it.

`SlackTransport.handleWebhook()` now reads the payload from the raw body that was signed, and refuses every request when the signing secret is empty or the timestamp is not a number.
