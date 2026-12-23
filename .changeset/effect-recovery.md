---
'digital-objects': minor
---

`createEffectRunner()` checks the deduplication window again after `authorize`. A slow check could
end after the window, and the provider was then called a second time without protection.

A caller that is denied while another caller starts the effect no longer puts it on hold, which
could make a healthy effect wait for outside evidence. It gets the effect as the other caller left
it, also when that is `completed`. Before, it got `outcome_conflict` then.
