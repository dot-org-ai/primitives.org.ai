---
'ai-functions': minor
---

Answers of Mistral models on Bedrock arrive in batch and flex runs. They were `undefined`.

**Breaking:** a batch or flex result without any answer has the status `failed`, for every provider. It was `completed` with the result `undefined`, for example when the provider refused. The error has the reason of a refusal if the provider gave one. An empty text with a normal end is still an answer, unless there is a schema.
