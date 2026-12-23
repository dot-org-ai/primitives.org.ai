---
'autonomous-agents': minor
'digital-workers': minor
---

**Breaking:** agents no longer report thoughts, actions and verdicts that never happened.

- `approve` of an agent with an `approvePolicy` now **throws** when the model fails or gives no verdict. It returned a refusal in the name of the agent, and a `Worker.rejected` event could follow. If you set `defaultApproved`, you still get that answer, now with `byDefault: true` and without `approvedBy`. `ApprovalResult` and `WorkerApproveOutput` of `digital-workers` have the new field, and `approve.all` counts such answers in its notes. If another approver still has an open request, `approve.any` returns `pending` although there is a default approval, and does not apply the default later.
- `AgentServiceCore.execute()` returns the status `failure` with an `error` when there is no model or it gives no answer, or a blank one. It returned `success` with "Thought process completed". A tool always fails, because an agent of this service stores no code for it: before, the model made up what the tool returned. The action `longRunningTask`, which only waited 100 ms, is gone.
- `coordinate()` returns the status `failed`, with the reasons in the new field `errors`, when an agent or the consensus has no result. If an agent does not exist, `sequential` and `parallel` also return `failed` and run the others, while the other types throw. Every type throws without agents, and so does an unknown type: both returned `completed`. **`sequential` and `parallel` now also run without a `goal`, which costs model calls.** They did nothing then and returned `completed`. With `collaborative`, `consensus` is now what the model finds that the agents agree on, not a fixed sentence.
- `notify()`, `agent.notify()`, `team.broadcast()` and `team.sendTo()` return `{ sent: false, notes }`, because they only write to the console. They returned nothing.
