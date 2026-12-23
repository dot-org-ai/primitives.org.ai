---
'autonomous-agents': minor
'digital-workers': minor
---

`decide()` works when an agent from `agentAsWorker()` chooses between options that are not all text. The model now sees each option as JSON with a number, gives the number, and you get the option itself. Before, it saw "[object Object]". Options that are all text have the same prompt as before.

`decide.withApproval()` accepts a worker, team or role as the approver, and a third argument with `via`, `transports` and the other options of `approve()`. With only an ID, it still throws, because an ID has no contacts. It no longer insists on Slack.
