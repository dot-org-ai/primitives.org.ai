---
'ai-props': minor
---

`EventBridge` counts the tries of an event by what the queue says. It counted in the body of the message, which stays the same, so each try was the first one. On a real queue:

- **An event goes to its `deadLetterQueue`** after `maxRetries` tries. It never did: the queue gave up first. `max_retries` of the queue consumer must not be lower than `maxRetries`.
- **The time between tries** grows from 2 to 60 seconds. It was always 2.
- **Without a `deadLetterQueue` in `EventBridge`**, the settings of the queue count, so its own `dead_letter_queue` gets the event, as before. In a test where you set `attempts` in the body, the event was dropped after `maxRetries`, and is now tried again.
- **If the `deadLetterQueue` refuses an event**, only that event is tried again, with an error in the console. The error went to the queue, which would have sent the other events of the batch again too.
- **An event whose data the `deserializer` refuses** counts as failed, and no longer brings the whole batch back.
