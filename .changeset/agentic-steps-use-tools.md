---
'services-as-software': minor
---

An `Agentic` step of a service now works with tools. The model was called only once: when it asked for a tool, the step ended and delivered an empty text as its result. Now it goes on until the model answers, for at most 10 model calls. The model also gets the parameters of each tool with their types, which were missing, and a name that Anthropic, OpenAI and Google accept: `communication_email_send` for `communication.email.send`, whose dots they refuse. Errors still have the own name of the tool. A call without a parameter that has `required: true` does not run the tool; the model is told instead.

- **Breaking:** the step, and with it the invocation, fails when the model still asks for tools after 10 calls, ends without a text, or gives an answer that was cut off. The `failed` event says which. All were delivered as a success before.
- **Reported costs become higher, because they were too low.** `cost-incurred` for an agentic step now has the tokens of all its model calls, and there are more calls than before. It is also emitted when the step fails after at least one call. After `cancel()` there is no such event, also for the calls that were already made.
