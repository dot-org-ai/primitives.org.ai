---
'ai-functions': minor
---

A tool of `createTool()` fits where a `Tool` is expected, so `createToolset(searchTool)` and `new AgenticLoop({ tools: [searchTool], maxSteps: 5 })` compile. TypeScript refused every tool whose parameters had a type.
