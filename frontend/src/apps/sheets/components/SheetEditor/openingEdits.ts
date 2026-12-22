export interface OpeningEditsOptions {
  isOpening: () => boolean
  mayEdit: () => boolean
  onDropped: () => void
  remember?: () => () => void
}

export function createOpeningEdits({
  isOpening,
  mayEdit,
  onDropped,
  remember = () => () => {},
}: OpeningEditsOptions) {
  const held: (() => void)[] = []

  function hold<Args extends unknown[]>(run: (...args: Args) => unknown) {
    return (...args: Args): unknown => {
      if (!isOpening()) return run(...args)
      const restore = remember()
      held.push(() => {
        restore()
        void run(...args)
      })
      return undefined
    }
  }

  function release() {
    const runs = held.splice(0)
    if (!runs.length) return
    if (!mayEdit()) return onDropped()
    const now = remember()
    for (const run of runs) run()
    now()
  }

  return { hold, release, hasHeld: () => held.length > 0 }
}
