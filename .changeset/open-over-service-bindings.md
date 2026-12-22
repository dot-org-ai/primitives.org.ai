---
"ai-database": minor
"ai-evaluate": minor
"ai-props": minor
"ai-providers": minor
"ai-tests": minor
"ai-workflows": minor
"autonomous-agents": minor
"digital-objects": minor
"digital-products": minor
"digital-tasks": minor
"digital-tools": minor
"digital-workers": minor
"human-in-the-loop": minor
---

Add `open()` to every `WorkerEntrypoint` service. Call it over a service binding: `const db = env.AI_DATABASE.open('my-namespace')`. The documented `env.SERVICE.connect()` never worked there, because `connect` is a service binding's built-in method for opening a TCP socket. `connect()` remains as a deprecated alias for code that holds a direct instance.

`ai-evaluate` now uses `open()` on its `test` binding.
