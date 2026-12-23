---
'language-models': minor
---

The model list is that of 22 December 2026: 393 new models, among them Claude Opus 5.6, Sonnet 5.6,
Haiku 5.5 and Fable 5.2, GPT-6.3 and Gemini 4, and the current prices of the others. Llama 4 Maverick
(`llama`) now counts $0.35 and $1 per million tokens instead of $0.136 and $0.68, Llama 3.3 70B
(`llama-70b`) $0.59 and $0.79 instead of $0.108 and $0.32.

No name moves to another model: the aliases, partial names such as `claude-opus` and the fallback
chains of known models stay as they were, except that `gpt-oss-20b` now falls back to
`gpt-oss-120b` before `gpt-oss-120b:exacto`. Name a newer model in full, such as `claude-opus-5.6`.

A short name that found nothing before finds a new model only if a single normal one fits:
`gemini-3.8` is `gemini-3.8-flash`. `gpt-6` or `claude-fable` could be several models, so `resolve()`
returns them unchanged, as before. New aliases are names that the makers document: `gpt-5.6` is
`gpt-5.6-sol`, `deepseek-flash` is `deepseek-v4.1-flash-1214`, `mistral-medium-latest` is
`mistral-medium-3-5`, `codestral-latest` is `codestral-2508`, and `grok-4.7-latest` is `grok-4.7`, as
for Grok 4.3, 4.5 and 4.6.

The 240 models that OpenRouter no longer has stay in the list with their last price and the new field
`delisted: true`. Models that are new to the list have the day in `added`.
