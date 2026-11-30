export function holdLock(name: string): Promise<(() => void) | null> {
  const locks = globalThis.navigator?.locks
  function releaseNothing() {}

  if (!locks) {
    return Promise.resolve(releaseNothing)
  }

  return new Promise((resolve) => {
    const options: LockOptions = { ifAvailable: true }
    function holdUntilReleased(lock: Lock | null) {
      if (!lock) {
        resolve(null)
        return
      }

      return new Promise<void>((release) => resolve(release))
    }

    function lockFailed() {
      resolve(releaseNothing)
    }

    void locks.request(name, options, holdUntilReleased).catch(lockFailed)
  })
}

export function hasLocks() {
  return !!globalThis.navigator?.locks
}
