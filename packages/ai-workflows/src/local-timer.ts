// Node reduces larger delays to 1 ms. Keep the original deadline across chunks.
export const MAX_TIMEOUT_MS = 2_147_483_647

/** The returned function always cancels the currently armed timeout. */
export function setLocalTimeout(callback: () => void, ms: number, unref = false): () => void {
  const deadline = Date.now() + ms
  let timer: ReturnType<typeof setTimeout>
  function arm(remaining: number) {
    timer =
      remaining > MAX_TIMEOUT_MS
        ? setTimeout(() => arm(deadline - Date.now()), MAX_TIMEOUT_MS)
        : setTimeout(callback, remaining)
    if (unref) timer.unref?.()
  }
  arm(ms)
  return () => clearTimeout(timer)
}

export function localDelay(ms: number): Promise<void> {
  return new Promise((resolve) => setLocalTimeout(resolve, ms))
}
