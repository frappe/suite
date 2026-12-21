import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

import { translationPlugin } from '@/platform/translation'

import BordersTool from './BordersTool.vue'
import { recentColours } from './recentColours'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Popover')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/TextInput')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Tooltip')),
}))

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
)

let cleanup: (() => void) | undefined
afterEach(() => cleanup?.())
beforeEach(() => {
  localStorage.clear()
  recentColours.value = []
})

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

async function openBorders(initial = '') {
  const root = document.createElement('div')
  document.body.append(root)
  const color = ref(initial)
  const app = createApp({
    setup: () => () =>
      h(BordersTool, {
        color: color.value,
        lineStyle: 'thin',
        'onUpdate:color': (v: string) => (color.value = v),
      }),
  })
  app.use(translationPlugin)
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  root.querySelector<HTMLButtonElement>('button[aria-label="Borders"]')!.click()
  await settle()
  return color
}

describe('BordersTool custom colour', () => {
  it('uses the Sheets colour picker, not a native colour input', async () => {
    await openBorders()
    expect(document.querySelector('.sn-borders input[type="color"]')).toBeNull()
    const trigger = document.querySelector<HTMLButtonElement>(
      '.sn-borders button[aria-label="Custom border colour"]',
    )
    expect(trigger).not.toBeNull()
  })

  it('sets the border colour from a hex typed in the picker', async () => {
    const color = await openBorders()
    document
      .querySelector<HTMLButtonElement>('.sn-borders button[aria-label="Custom border colour"]')!
      .click()
    await settle()
    const hex = document.querySelector<HTMLInputElement>('input[aria-label="Hex colour"]')!
    hex.value = '12AB34'
    hex.dispatchEvent(new Event('input', { bubbles: true }))
    hex.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await settle()
    expect(color.value).toBe('#12ab34')
  })

  it('shows a custom colour on its trigger', async () => {
    await openBorders('#12ab34')
    const swatch = document.querySelector<HTMLElement>(
      '.sn-borders button[aria-label="Custom border colour"]',
    )
    expect(swatch?.style.background).toBe('rgb(18, 171, 52)')
  })
})
