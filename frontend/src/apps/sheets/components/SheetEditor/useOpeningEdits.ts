export interface OpeningEditsOptions {
  isOpening: () => boolean
  mayEdit: () => boolean
  onDropped: (count: number) => void
}

export function useOpeningEdits({ isOpening, mayEdit, onDropped }: OpeningEditsOptions) {
  const held: (() => void)[] = []

  function hold<Args extends unknown[]>(run: (...args: Args) => unknown) {
    return (...args: Args): unknown => {
      if (!isOpening()) return run(...args)
      held.push(() => void run(...args))
      return undefined
    }
  }

  function release() {
    const runs = held.splice(0)
    if (!runs.length) return
    if (!mayEdit()) return onDropped(runs.length)
    for (const run of runs) run()
  }

  return { hold, release, hasHeld: () => held.length > 0 }
}
