---
'ai-props': minor
---

`EventBridge` counts the tries of an event by what the queue says. It counted in the body of the message, which stays the same, so each try was the first one. On a real queue:

- **An event goes to its `deadLetterQueue`** after `maxRetries` tries. With a `maxRetries` over 1 it never did: the queue gave up first. `max_retries` of the queue consumer must not be lower than `maxRetries`.
- **The time between tries** grows from 2 to 60 seconds. It was always 2.
- **Without a `deadLetterQueue` in `EventBridge`** and with a `maxRetries` over 1, the settings of the queue count, so its own `dead_letter_queue` gets the event, as before. In a test where you set `attempts` in the body, the event was dropped after `maxRetries`, and is now tried again.
- **With a `maxRetries` of 0 or 1 and no `deadLetterQueue`**, an event is still tried once and then dropped. The console now has an error for it.
- **The type and the ID of an event** are in quotes in the messages in the console, and cut off after 200 characters.
- **If the `deadLetterQueue` refuses an event**, only that event is tried again, with an error in the console. The error went to the queue, which would have sent the other events of the batch again too. When the queue gives up, the event is lost, unless the queue has its own `dead_letter_queue`.
- **An event whose data the `deserializer` refuses** counts as failed, and no longer brings the whole batch back.
