import { afterEach, describe, expect, it, vi } from 'vitest'

import { layoutText } from './text-layout'

if (!('fonts' in document))
  Object.defineProperty(document, 'fonts', { value: new EventTarget(), configurable: true })

afterEach(() => vi.unstubAllGlobals())

function countWraps() {
  let wraps = 0
  vi.stubGlobal(
    'FormData',
    class {
      constructor(private form: HTMLFormElement) {
        wraps += 1
      }
      get() {
        return this.form.querySelector('textarea')?.value ?? ''
      }
    },
  )
  return () => wraps
}

describe('laying out wrapped text', () => {
  it('measures a label once and remembers it until its text, size or font changes', () => {
    const wraps = countWraps()

    const first = layoutText('Ship it', 140, 16, true)
    const again = layoutText('Ship it', 140, 16, true)
    expect(again).toEqual(first)
    expect(wraps()).toBe(1)

    layoutText('Ship it now', 140, 16, true)
    layoutText('Ship it', 120, 16, true)
    layoutText('Ship it', 140, 20, true)
    layoutText('Ship it', 140, 16, true, { fontWeight: 700 })
    expect(wraps()).toBe(5)
  })

  it('measures again once a web font finishes loading', () => {
    const wraps = countWraps()
    layoutText('Font arrives later', 150, 16, true)
    layoutText('Font arrives later', 150, 16, true)
    expect(wraps()).toBe(1)

    document.fonts.dispatchEvent(new Event('loadingdone'))
    layoutText('Font arrives later', 150, 16, true)
    expect(wraps()).toBe(2)
  })
})
