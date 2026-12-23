---
'ai-functions': patch
---

The `fetch` of a code function is no longer lost when it is inherited or comes from a getter of a class (`define.code()`), and a list of hosts counts as it was when you called or stored the function.

`generateAndRunCode()` refuses a wrong `fetch` before it asks the model. For `define(name, args, { fetch })`, the same hosts in another order are the same, and `null` as the third argument means no options.
