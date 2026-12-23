---
'digital-workers': minor
---

`image()`, `image.variations()` and `image.edit()` work with OpenAI itself as the gateway, also at the host of a region such as `https://eu.api.openai.com/v1`.

- Such a host gets `OPENAI_API_KEY` for each model, and not `AI_GATEWAY_TOKEN`. The path has no `/openai`, and the prefix `openai/` is not part of the name of the model that is sent.
- **Breaking:** a `gatewayUrl`, `AI_GATEWAY_URL` or `IMAGE_GATEWAY_URL` that does not start with `https://` or `http://` gives an error that names the setting. It said only `Invalid URL`. One with a user name or password gives such an error too, which does not show them. The error of `fetch()` did.

`notify()` prints only the host of a web address when it cannot send for lack of a transport. The address of a webhook can be a secret itself. It shows nothing of an address without `https://`. The errors of transports, also in `ask()` and `approve()`, do not have the address of a webhook, its path or its query either. A single value or part of the path is hidden from 16 characters, so that an error keeps words such as `production`. If you keep such logs, replace those webhooks.
