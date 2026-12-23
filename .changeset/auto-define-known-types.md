---
'ai-functions': patch
---

`define(name, args)` and `aiProxy` no longer guess when the model that classifies a function gives no known type. They took it as `generative`, so a model could write the result of a function such as `approveRefund`. Now they throw, and define nothing.

The model is also told that a function whose result is the answer of a person is always `human`, and it chooses from the channels that exist: `chat`, `email`, `phone`, `sms`, `workspace` and `web`. It could choose `slack` and `custom`, which `HumanChannel` does not have. The model can still classify a function wrongly, so define one that needs a person with `define.human()`.
