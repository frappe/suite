import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

import { translationPlugin } from '@/platform/translation'

import ColorPicker from './ColorPicker.vue'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Button')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Popover')),
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/TextInput')),
}))
vi.mock('@/apps/slides/stores/copyPaste', () => ({ copyToClipboard: vi.fn() }))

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

async function settle() {
  for (let i = 0; i < 5; i++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

async function openPicker(initial: string) {
  const color = ref(initial)
  const events: string[] = []
  const root = document.createElement('div')
  document.body.append(root)
  const app = createApp({
    setup: () => () =>
      h(ColorPicker, {
        modelValue: color.value,
        'onUpdate:modelValue': (value: string) => {
          events.push(`set ${value}`)
          color.value = value
        },
        onColordown: () => events.push('down'),
        onColorup: () => events.push('up'),
      }),
  })
  app.use(translationPlugin)
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }

  root.querySelector<HTMLElement>('.cursor-pointer')!.click()
  await settle()
  return { color, events }
}

function hexInput() {
  return document.querySelector<HTMLInputElement>('input[aria-label="Hex color input"]')!
}

async function typeOverHex(text: string) {
  hexInput().value = ''
  for (const char of text) {
    const input = hexInput()
    input.value += char
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
  }
}

async function pressEnter() {
  const input = hexInput()
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await settle()
}

describe('ColorPicker hex box', () => {
  it('applies a typed hex code on Enter as one undo step', async () => {
    const { color, events } = await openPicker('#ffffffff')

    await typeOverHex('#1A73E8')
    expect(hexInput().value).toBe('#1A73E8')
    expect(events).toEqual([])

    await pressEnter()
    expect(color.value).toBe('#1a73e8ff')
    expect(events).toEqual(['down', 'set #1a73e8ff', 'up'])
    expect(hexInput().value).toBe('#1A73E8')
  })

  it('goes back to the current colour when the typed value is not a colour', async () => {
    const { color, events } = await openPicker('#ffffffff')

    await typeOverHex('#1A7Z')
    expect(hexInput().value).toBe('#1A7Z')

    await pressEnter()
    expect(hexInput().value).toBe('#FFFFFF')
    expect(color.value).toBe('#ffffffff')
    expect(events).toEqual([])
  })

  it('drops a typed hex code when the next press is elsewhere in the picker', async () => {
    const { color, events } = await openPicker('#cdc0c0ff')
    await typeOverHex('#1A73E8')

    const square = document.querySelector<HTMLElement>('.rounded-t-4')!
    square.closest('.rounded-6')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    hexInput().dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(events).toEqual([])
    expect(hexInput().value).toBe('#CDC0C0')

    square.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 30, clientY: 30 }))
    window.dispatchEvent(new MouseEvent('mouseup'))
    await settle()
    expect(events).toEqual(['down', `set ${color.value}`, 'up'])

    await typeOverHex('#1A73E8')
    const [, opacitySlider] = document.querySelectorAll<HTMLElement>('[class*="h-1/5"]')
    opacitySlider.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 0 }))
    window.dispatchEvent(new MouseEvent('mouseup'))
    await settle()
    expect(hexInput().value).toBe(color.value.slice(0, 7).toUpperCase())
  })
})

describe('ColorPicker opacity slider', () => {
  it('fades to the picked colour, not its pure hue', async () => {
    await openPicker('#cdc0c0ff')

    const [, opacitySlider] = document.querySelectorAll<HTMLElement>('[class*="h-1/5"]')
    expect(opacitySlider.style.backgroundImage).toContain(
      'linear-gradient(to right, rgba(205, 192, 192, 0), rgb(205, 192, 192))',
    )
  })
})
