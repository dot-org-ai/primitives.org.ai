---
'digital-workers': minor
'digital-tasks': minor
'autonomous-agents': minor
'ai-functions': minor
'@org.ai/types': minor
---

The services on Workers AI ask `@cf/meta/llama-3.3-70b-instruct-fp8-fast`. Cloudflare stopped `@cf/meta/llama-3.1-8b-instruct` on 30 May 2026 and requests to it fail. This concerns `askAI()` and `decide()` of `DigitalWorkersService`, `executeWithAI()` of `TaskService`, and the plans and the actions `think` and `reason` of `AgentService`.

- **Output costs 2.7 times as much as with the old model:** $2.253 instead of $0.827 per million tokens. Input costs $0.293 instead of $0.282.
- The prompt and the answer can have 24,000 tokens together instead of 7,968, so a long prompt gets a longer answer.
- The variable `WORKERS_AI_MODEL` chooses another model. It must give its answer in `response` and have a context window of at least 24,000 tokens.

A batch for the `cloudflare` provider without a model asks the same model. It asked `mistral/mistral-7b-instruct-v0.1` at the address of OpenAI, which could not answer. A batch with a model of Workers AI now goes to the chat address that the AI Gateway has for it, with the API token.

New in `@org.ai/types/workers-ai`: `WORKERS_AI_MODEL`, the default, and `answerText(response)`.
