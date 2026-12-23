---
'digital-workers': minor
---

Questions sent to Slack can offer answers as buttons, and the answer is recorded as it was offered.

- `HumanRequestProcessor.submitRequest()` accepts `choices` for a question on Slack. Before, there was no way to pass them, so these questions had no buttons. It refuses more than 5 choices, and `choices` on an approval, a notification or an email. `HumanRequest` and `CreateRequestData` have the new optional `choices`, which your own store may keep.
- A choice with spaces, such as `Ship it now`, was reported as `Ship+it+now`, because `SlackTransport.handleWebhook()` did not decode `+` in the form that Slack sends. **If your code replaces `+` with a space in answers, remove that.** A real plus sign now stays one.
- With `notifyRequestor`, an answered question was announced as "Your request ... was rejected". The message is now `Your question "..." was answered: ...`, with as much of the answer as fits in a Slack message. An answer that is not text, a number or a boolean is left out.
