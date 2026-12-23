---
'ai-functions': minor
---

**Breaking:** an item of a batch or flex run fails when its answer was blocked, also if there is a text. The text passed as the answer, although it was the message of a guardrail or only the part before the filter. The error says `The answer was blocked (it stopped with '…')`, and `result` still has the text. This holds for:

- Bedrock: `guardrail_intervened`, `content_filtered` and `refusal`, and a guardrail that `amazon-bedrock-guardrailAction` tells of
- OpenAI: `content_filter`
- Claude: `refusal`
- Google: `SAFETY`, `RECITATION`, `BLOCKLIST`, `PROHIBITED_CONTENT` and `SPII`, also as the reason why it blocked the prompt

An answer that the provider calls malformed, such as `malformed_model_output` of Bedrock, fails too.
