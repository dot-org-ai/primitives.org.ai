---
'ai-evaluate': minor
---

**Breaking:** the SDK in the sandbox (`sdk: true`) no longer makes up answers. These now throw an error that says what is missing:

- `ai` and all of its methods without `sdk: { aiGatewayUrl }`. They returned "Mock AI response to: …", or random numbers as an embedding.
- `db.search({ semantic: true })` without `aiGatewayUrl`, or when the gateway fails. It searched the text for parts of words instead.
- `ai.embed()` when the gateway returns no embedding. It returned `[]`.
- `ai.classify()` when the model names none of the labels. It returned the first label.
- `ai.extract()` when the answer is not JSON. It returned `{ _extracted: true, raw }`. JSON in a code block works now.
- `db.generate()` and `db.get(id, { generate: true })`. They stored a thing without content.
- `actor().send()`. It returned `{ delivered: true }`, although nothing received the message.

`ai.classify()` no longer returns `confidence`, which was always 0.9. `next()` of a job with a cron expression is `null`, because such a job is only registered. It was one minute from now.
