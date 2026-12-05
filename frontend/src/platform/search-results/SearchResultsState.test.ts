import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h } from 'vue'

import SearchResultsState from './SearchResultsState.vue'

let cleanup: (() => void) | undefined
afterEach(() => cleanup?.())

function render(props: Record<string, unknown>) {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    setup: () => () =>
      h(SearchResultsState, { title: 'Nothing matches', retry: async () => {}, ...props }),
  })
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  return root
}
// frappe-ui's Button is stubbed under test, leaving its label on the element.
const button = (root: Element, label: string) =>
  root.querySelector<HTMLButtonElement>(`button[label="${label}"]`)

describe('SearchResultsState', () => {
  it('says a failed search failed, with a retry instead of the ways out of an empty one', () => {
    const retry = vi.fn(async () => {})
    const widen = vi.fn()
    const root = render({
      failed: true,
      waysOut: [{ label: 'Search all accounts', onClick: widen }],
      retry,
    })

    expect(root.textContent).toContain('didn’t go through')
    expect(root.textContent).not.toContain('Nothing matches')
    expect(button(root, 'Search all accounts')).toBeNull()

    button(root, 'Retry')!.click()
    expect(retry).toHaveBeenCalledOnce()
  })

  it('offers the ways out of an empty search', () => {
    const widen = vi.fn()
    const root = render({ waysOut: [{ label: 'Search all accounts', onClick: widen }] })

    expect(root.textContent).toContain('Nothing matches')
    button(root, 'Search all accounts')!.click()
    expect(widen).toHaveBeenCalledOnce()
  })
})
