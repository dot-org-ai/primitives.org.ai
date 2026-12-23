---
'ai-functions': minor
---

- `generateText()` and `streamText()` take tools with names such as `communication.email.send`, which providers refuse. The model gets a name that fits, such as `communication_email_send`. Tool calls, results and steps have your own names.
- `toolInputForModel()` keeps arguments that the schema does not name if it allows them with `additionalProperties`. It always left them out.
