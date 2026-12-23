---
'digital-workers': minor
---

`$.notify`, `$.ask`, `$.approve`, `$.decide` and `Worker.do`, and the exported `notifyAction`, `askAction`, `approveAction` and `decideAction`, now do what they say. They were placeholders: they reported a message as sent that never went out, returned "Pending response..." as an answer, named an approver who was never asked, always chose the first option, and called work complete that nobody did. They now call `notify()`, `ask()`, `approve()`, `decide()` and `do()` of this package, with the same dispatchers, transports, timeouts and errors.

**Breaking:**

- They throw when no transport can reach the target, also when the target is only an ID. Nothing is sent then.
- `Worker.do` throws when the target has no `do` dispatcher. `maxRetries` has no effect, because a repeat could do half-finished work twice.
- `Worker.decide` throws when `object` is a worker without a `decide` dispatcher. With a text, and in `$.decide`, the AI decides, which needs a configured model.
- `$.ask` and `$.approve` return when a message on a channel such as Slack is sent. The result then has the new field `pending`, with the `requestId`. `answer` is `undefined`, `approved` is `false`, and `answeredBy`, `approvedBy` and their dates are absent.
- `Worker.answered`, `Worker.approved` and `Worker.rejected` follow only a real answer. If an event cannot be sent, the action still returns its result and logs the error, so that nobody is asked again.

The results of `ask()` and `approve()` also have `pending` when there is no answer yet. Nothing else about them changes.
