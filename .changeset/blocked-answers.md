---
'ai-functions': minor
---

**Breaking:** an item of a batch or flex run fails when its answer was blocked, also if there is a text. The text passed as the answer, although it was the message of a guardrail or only the part before the filter. The error says `The answer was blocked (it stopped with '…')`, or `blocked or changed by a guardrail`, and `result` still has the text. This holds for:

- Bedrock: `guardrail_intervened`, `content_filtered` and `refusal`, and a guardrail that `amazon-bedrock-guardrailAction` tells of
- OpenAI: `content_filter`
- Claude: `refusal`
- Google: `SAFETY`, `RECITATION`, `BLOCKLIST`, `PROHIBITED_CONTENT` and `SPII`, also as the reason why it blocked the prompt

**A guardrail of Bedrock that only masks values**, such as names, stops with `guardrail_intervened` as well. If the response has a trace, and its actions only mask, the item has its answer. Without a trace the two look the same, so an item with a masked answer fails too: its text is in `result`. With a trace, Converse says `guardrail_intervened` also when the masked answer was cut off at its limit of tokens, so such an answer passes although it is not complete.

An answer that the provider calls malformed, such as `malformed_model_output` of Bedrock, fails too.
