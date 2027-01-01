import { expect, it, vi } from 'vitest'
import { shareStream } from '../src/shared-stream.js'

const wait = () => new Promise((resolve) => setTimeout(resolve, 2))

/** Counts to 5 */
function counting() {
  const state = { sent: 0, starts: 0, isClosed: false }
  const start = async function* () {
    state.starts++
    try {
      while (state.sent < 5) {
        await wait()
        yield ++state.sent
      }
    } finally {
      state.isClosed = true
    }
  }
  return { state, start }
}

it('asks the source for no more than the fastest reader needs', async () => {
  const { state, start } = counting()
  const read = shareStream(start, { isEager: false, onStop: () => {} })
  const [fast, slow] = [read(), read()]
  expect(state.starts).toBe(0)
  for (const expected of [1, 2, 3]) expect((await fast.next()).value).toBe(expected)
  expect((await slow.next()).value).toBe(1)
  await wait()
  await wait()
  expect(state).toEqual({ sent: 3, starts: 1, isClosed: false })
})

it('reads ahead if it is eager', async () => {
  const { state, start } = counting()
  await shareStream(start, { isEager: true, onStop: () => {} })().next()
  await vi.waitFor(() => expect(state).toEqual({ sent: 5, starts: 1, isClosed: true }), 10_000)
})

it.each([true, false])('closes the source with its last reader, eager: %s', async (isEager) => {
  const { state, start } = counting()
  const onStop = vi.fn()
  const read = shareStream(start, { isEager, onStop })
  const [one, two] = [read(), read()]
  await Promise.all([one.next(), two.next()])
  await one.return(undefined)
  expect(onStop).not.toHaveBeenCalled()
  await two.return(undefined)
  expect(onStop).toHaveBeenCalledOnce()
  await vi.waitFor(() => expect(state.isClosed).toBe(true), 10_000)
  expect(state.sent).toBeLessThan(5)
  const late = read()
  expect((await late.next()).value).toBe(1)
  await expect(late.next()).rejects.toBe(onStop.mock.calls[0]![0])
  expect(state.starts).toBe(1)
})

it('gives an error of the source to every reader, also if it is undefined', async () => {
  const read = shareStream(
    async function* () {
      yield 1
      throw undefined
    },
    { isEager: false, onStop: () => {} }
  )
  for (const reader of [read(), read()]) {
    expect((await reader.next()).value).toBe(1)
    await expect(reader.next()).rejects.toBeUndefined()
  }
})
