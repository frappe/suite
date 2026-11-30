const INPUTS = ['pointerdown', 'keydown']

export function waitForFocusBack() {
  let pending: (() => void) | null = null

  function drop() {
    pending = null
    for (const type of INPUTS) {
      document.removeEventListener(type, drop, true)
    }
  }

  function wait(act: () => void) {
    pending = act
    for (const type of INPUTS) {
      document.addEventListener(type, drop, { capture: true, once: true })
    }
  }

  function focused() {
    const act = pending
    drop()
    act?.()
  }

  return { wait, focused }
}
