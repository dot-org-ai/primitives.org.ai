---
'ai-functions': patch
---

The model that classifies a function for `define(name, args)` and `aiProxy` is now told that a function whose result is the answer of a person is always `human`. It chooses from the channels that exist: `chat`, `email`, `phone`, `sms`, `workspace` and `web`. It could choose `slack` and `custom`, which `HumanChannel` does not have.

An unknown type is refused, as before, and nothing is defined. The model can still classify a function wrongly, so define one that needs a person with `define.human()`.
