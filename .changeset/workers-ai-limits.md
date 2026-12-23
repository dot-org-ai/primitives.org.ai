---
'digital-workers': minor
'autonomous-agents': minor
'@org.ai/types': minor
---

The services on Workers AI set a limit for the answer: up to 2048 tokens, and less after a long prompt. Without one, Workers AI stops after 256 tokens. This concerns `askAI()` and `decide()` of `DigitalWorkersService`, and the plans and the actions `think` and `reason` of `AgentService`.

**Breaking:** they fail when the answer was still cut off. The part of it was taken as the answer.

New: `@org.ai/types/workers-ai` with `outputLimit(prompt)` and `isCutOff(response, limit)`.
