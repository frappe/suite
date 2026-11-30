export const HOLD_UP_MS = 10_000

export function withinTenSeconds(work: Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const tenSeconds = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, HOLD_UP_MS)
  })
  return Promise.race([work, tenSeconds]).finally(() => clearTimeout(timer))
}
