---
'digital-workers': minor
---

`ask.choose()` and `ask.yesNo()` offer the answers as buttons on Slack. Before, they sent text only, so there was nothing to click. The buttons carry the request ID that `answer` reports.

As with `approve()`, the functions do not wait for the click. Read it in the route that receives Slack interactions, with `SlackTransport.handleWebhook()`: `value` is `{ choice, requestId }`, and `userId` is the person who clicked, whom you must compare with the person you asked. `HumanRequestProcessor.handleSlackWebhook()` answers only requests that the processor sent.

With more than 5 choices, or an empty one or one of more than 75 characters, the message holds the list only, because Slack would refuse the buttons. `ask()` itself knows no answers and sends no buttons.
