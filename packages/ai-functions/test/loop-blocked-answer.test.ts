/** AgenticLoop called an answer that a filter blocked a normal end */
import { expect, it } from 'vitest'
import { AgenticLoop, type ModelResponse } from '../src/index.js'

it.each<[Partial<ModelResponse>, string]>([
  [{ finishReason: 'content_filter' }, 'content_filter'],
  [{ finishReason: 'stop', rawFinishReason: 'refusal' }, 'content_filter'],
  [{ finishReason: 'stop', rawFinishReason: 'SAFETY' }, 'content_filter'],
  [{ finishReason: 'content_filter', rawFinishReason: 'max_tokens' }, 'content_filter'],
  [{ finishReason: 'error' }, 'error'],
  [{ finishReason: 'stop', rawFinishReason: 'malformed_model_output' }, 'error'],
  [{ finishReason: 'length' }, 'length'],
  [{ finishReason: 'stop', rawFinishReason: 'end_turn' }, 'stop'],
])('ends for %j with %s, and keeps the text', async (end, stopReason) => {
  const generate = async () => ({ text: 'Once', ...end } as ModelResponse)
  const loop = new AgenticLoop({ tools: [], maxSteps: 3 })
  const input = { model: { generate }, prompt: 'Hi' }
  expect(await loop.run(input)).toMatchObject({ text: 'Once', steps: 1, stopReason })
  const events = []
  for await (const event of loop.stream(input)) events.push(event)
  expect(events.at(-1)).toMatchObject({ type: 'end', stopReason })
})
