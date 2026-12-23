import { expect } from 'vitest'

/** Text of a stranger may never take longer than this. CI machines are slower than ours. */
const LIMIT_MS = 10_000
/** Below this, the clock says too little to compare two times */
const COMPARED_MS = 300

/** Uses Date, because performance.now() stands still during synchronous code in workerd */
async function time(run: () => unknown): Promise<number> {
  const started = Date.now()
  await run()
  return Date.now() - started
}

/** The best of three, so that a pause of the machine decides nothing */
async function bestTime(run: () => unknown): Promise<number> {
  return Math.min(await time(run), await time(run), await time(run))
}

/**
 * Checks that the time to read a text grows with its length, and not with the square of it: that
 * would take 4 times as long for twice the text, which can still be under the limit on a fast machine.
 */
export async function expectFast<Text>(
  label: string,
  length: number,
  fill: (length: number) => Text,
  read: (text: Text) => unknown
): Promise<void> {
  const text = fill(length)
  const once = await time(() => read(text))
  expect(once, label).toBeLessThan(LIMIT_MS)
  if (once < COMPARED_MS) return
  const half = fill(length / 2)
  const [whole, part] = [await bestTime(() => read(text)), await bestTime(() => read(half))]
  if (whole < COMPARED_MS) return
  expect(whole / part, `${label}: ${whole} ms, and ${part} ms for half of it`).toBeLessThan(3)
}
