---
"ai-providers": patch
---

Release everything the llm.do WebSocket client holds. `LLM.close()` now cancels a reconnect that is waiting and closes a socket that is still connecting. `connect()` rejects when the socket closes before it opens, and an open streaming response fails when the connection ends instead of waiting forever. `LLMConfig.url` is optional and defaults to `wss://llm.do/ws`, as documented.
