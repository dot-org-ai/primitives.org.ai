---
'digital-tasks': minor
---

`executeWithAI()` allows an answer of up to 2048 tokens, and less after a long prompt, so that both fit into the context window of the model. It was 256.

**Breaking:** a task whose answer was still cut off fails. It counted as completed, with a part of the answer as its output.
