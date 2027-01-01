---
'ai-functions': minor
---

Batch and flex runs read all text parts of an answer, for Bedrock, Claude, Google, OpenAI and the Cloudflare AI Gateway. They gave only the first part, so an answer in two parts lost its end. With Gemini, that part could also be the model's thinking, which is left out now.
