---
'ai-functions': minor
---

Values in prompts are safer:

- A `URL` in an object, array, Map or Set goes into the prompt without its user name and password. A `URL` that is itself the value of the template stays as it is.
- **Breaking:** a value with more than 1,000,000 values in it throws a `TypeError`. The same object in many places counts each time, so a small object could fill the memory.
