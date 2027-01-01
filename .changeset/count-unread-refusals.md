---
'ai-functions': minor
---

`withBudget()` and `budgetMiddleware()` count a refusal of the OpenAI Responses API, and a prompt that Google blocked, also outside a stream. The packages of the AI SDK throw an error for them, so their tokens were not counted, although they are paid for. The `BlockedAnswerError` has the `usage` too.
