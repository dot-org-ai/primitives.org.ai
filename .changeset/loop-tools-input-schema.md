---
'ai-functions': minor
---

Tools reach the model in a form that providers accept:

- The tools of `AgenticLoop.getToolsForSDK()` also have `inputSchema`, which the AI SDK reads since version 5. With only `parameters`, `generateText()` told the model of no parameters.
- **Breaking for tools with a dot, a space or another special character in the name:** the keys of `getToolsForSDK()` are names that Anthropic, OpenAI and Google accept, such as `web_search` for `web.search`. The name `__proto__` becomes `___proto__`; a tool with that name was missing before. `run()` and `stream()` still report `web.search`. Their `messages` have the name that the model used.
- New: `toolNamesForModel(names)` gives such names and the way back, and `toolInputForModel(schema)` makes a tool input for the AI SDK from a JSON Schema.
- A function with `type: 'agentic'` tells the model the parameters of its tools, and not only their names and descriptions.
