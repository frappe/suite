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

  it('offers the first way out as the one button and the rest as links', () => {
    const narrow = vi.fn()
    const widen = vi.fn()
    const root = render({
      description: 'Searched only ada@example.com.',
      waysOut: [
        { label: 'Remove filters', onClick: narrow },
        { label: 'Search all accounts', onClick: widen },
      ],
    })

    expect(root.textContent).toContain('Nothing matches')
    expect(button(root, 'Search all accounts')).toBeNull()
    button(root, 'Remove filters')!.click()
    expect(narrow).toHaveBeenCalledOnce()

    const link = [...root.querySelectorAll<HTMLButtonElement>('p button')].find(
      (el) => el.textContent?.trim() === 'Search all accounts',
    )
    expect(link?.parentElement?.textContent).toContain('Searched only ada@example.com.')
    link!.click()
    expect(widen).toHaveBeenCalledOnce()
  })
})
