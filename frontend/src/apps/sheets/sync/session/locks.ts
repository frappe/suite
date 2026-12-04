export interface HeldLock {
  release(): void
}

const FREE: HeldLock = { release: () => {} }

export function holdLock(name: string, signal?: AbortSignal): Promise<HeldLock | null> {
  const locks = globalThis.navigator?.locks
  if (!locks) return Promise.resolve(signal ? null : FREE)
  return new Promise((resolve) => {
    const hold = (lock: Lock | null) => {
      if (!lock) {
        resolve(null)
        return undefined
      }
      return new Promise<void>((release) => resolve({ release }))
    }
    const options: LockOptions = signal ? { signal } : { ifAvailable: true }
    locks.request(name, options, hold).catch(() => resolve(signal ? null : FREE))
  })
}
