---
'digital-workers': minor
---

**Breaking:** `ask()` and `approve()`, and with them `$.ask` and `$.approve`, use only the channels that `via` names. If the worker had no contact for it, such as `via: 'sms'` for somebody without SMS, the message went to another channel, such as Slack. They now throw. An empty list throws too.

With a list, they try each channel in order until one takes the message. Before, they used only the first. All messages of one request have the same `requestId`. If every channel fails, the error gives every reason.
