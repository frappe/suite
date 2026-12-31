import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h } from 'vue'

import { confirm, FeedbackProvider } from '.'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../node_modules/frappe-ui/src/utils/dialog')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/FrappeUIProvider')),
  ...(await import('../../../../node_modules/frappe-ui/src/components/Toast/toast')),
}))

let unmount: (() => void) | undefined

afterEach(() => {
  unmount?.()
  unmount = undefined
  document.body.innerHTML = ''
})

async function opened(options: Parameters<typeof confirm>[0]) {
  const host = document.createElement('div')
  document.body.append(host)
  const app = createApp({ render: () => h(FeedbackProvider) })
  app.mount(host)
  unmount = () => app.unmount()
  const answer = confirm(options)
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull())
  await vi.waitFor(() =>
    expect(document.querySelector('[role="dialog"]')?.contains(document.activeElement)).toBe(true),
  )
  return { answer }
}

async function focusedOnOpen(options: Parameters<typeof confirm>[0]): Promise<string> {
  await opened(options)
  const focused = document.activeElement
  const label = focused?.textContent?.trim() ?? ''
  if (focused instanceof HTMLElement) focused.click()
  await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull())
  return label
}

describe('a confirm dialog', () => {
  it('opens with focus on the confirm button', async () => {
    expect(await focusedOnOpen({ title: 'Move 2 items?', confirmLabel: 'Move' })).toBe('Move')
  })

  it('opens with focus on Cancel when the action destroys something', async () => {
    expect(
      await focusedOnOpen({
        title: 'Delete forever?',
        confirmLabel: 'Delete forever',
        destructive: true,
      }),
    ).toBe('Cancel')
  })

  it('opens with focus on Cancel when the action is risky', async () => {
    expect(
      await focusedOnOpen({ title: 'Open this site?', confirmLabel: 'Open anyway', caution: true }),
    ).toBe('Cancel')
  })

  it("runs the choice in Cancel's place only when that is pressed, not when the dialog is closed", async () => {
    const block = vi.fn()
    const options = {
      title: 'Open this site?',
      insteadOfCancel: { label: 'Block sender', onClick: block },
      caution: true,
    }
    const closed = await opened(options)
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    expect(await closed.answer).toBe(false)
    expect(block).not.toHaveBeenCalled()
    unmount?.()

    const pressed = await opened(options)
    expect(document.activeElement?.textContent?.trim()).toBe('Block sender')
    if (document.activeElement instanceof HTMLElement) document.activeElement.click()
    expect(await pressed.answer).toBe(false)
    expect(block).toHaveBeenCalledOnce()
  })
})
