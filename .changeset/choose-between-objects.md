---
'autonomous-agents': minor
'digital-workers': minor
---

`decide()` works when an agent from `agentAsWorker()` chooses between options that are not all text. The model now sees each option as JSON with a number, gives the number, and you get the option itself. Before, it saw "[object Object]". The same holds for a text that has a line break or ` | `, or starts or ends with a space or a bar, and for a single option that ends like a type, such as `(number)`. Other options that are all text have the same prompt as before.

When the AI decides without a worker, also in the worker service (`digital-workers/worker`), it sees text options as JSON too, so that a line break in one cannot imitate another option.

`decide.withApproval()` accepts a worker, team or role as the approver, and a third argument with `via`, `transports` and the other options of `approve()`. With only an ID, it still throws, because an ID has no contacts. It no longer insists on Slack.
