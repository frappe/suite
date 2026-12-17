import { Tooltip } from 'frappe-ui'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, isVNode, nextTick, ref, type App, type VNode } from 'vue'

import { translationPlugin } from '@/platform/translation'
import { setCatalog } from '@/platform/translation/translate'

import ColorPicker from './ColorPicker.vue'
import { recentColours, rememberColour } from './recentColours'

vi.mock('frappe-ui', async () => ({
  ...(await import('../../../../../../node_modules/frappe-ui/src/components/Popover')),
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

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

type PickerProps = { modelValue?: string; title?: string; [key: string]: unknown }

function mountPicker(props: PickerProps = {}) {
  const root = document.createElement('div')
  document.body.append(root)
  const value = ref(props.modelValue ?? '')
  const app = createApp({
    setup: () => () =>
      h(ColorPicker, {
        title: 'Min colour',
        ...props,
        modelValue: value.value,
        'onUpdate:modelValue': (v: string) => (value.value = v),
      }),
  })
  app.use(translationPlugin)
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  const trigger = root.querySelector<HTMLButtonElement>(
    `button[aria-label="${props.title ?? 'Min colour'}"]`,
  )!
  return Object.assign(trigger, { model: value, app })
}

async function openPicker(props: PickerProps = {}) {
  const trigger = mountPicker(props)
  trigger.click()
  await settle()
  return trigger
}

function tooltipTexts(app: App): string[] {
  const out: string[] = []
  const walk = (v: VNode | null | undefined) => {
    if (!v) return
    if (v.type === Tooltip && v.props?.text) out.push(String(v.props.text))
    if (v.component) walk(v.component.subTree)
    if (Array.isArray(v.children)) for (const c of v.children) if (isVNode(c)) walk(c)
  }
  walk(app._instance?.subTree)
  return out
}

const swatch = (c: string) =>
  document.querySelector<HTMLButtonElement>(`.sn-cp-grid .sn-cp-sw[title="${c}"]`)
const recentRow = () =>
  [...document.querySelectorAll<HTMLButtonElement>('.sn-cp-recent .sn-cp-sw')].map((b) => b.title)

const FILL = {
  title: 'Fill colour',
  allowDefault: true,
  defaultLabel: 'No fill',
  defaultText: 'None',
  fallback: '#ffffff',
}
const TEXT = {
  title: 'Text colour',
  allowDefault: true,
  defaultLabel: 'Default text color',
  fallback: '#171717',
}

describe('ColorPicker', () => {
  beforeEach(() => {
    localStorage.clear()
    recentColours.value = []
  })

  it('has white and black at the two ends of the grey row', async () => {
    await openPicker()
    const titles = [...document.querySelectorAll<HTMLButtonElement>('.sn-cp-grid .sn-cp-sw')].map(
      (b) => b.title,
    )
    expect(titles[0]).toBe('#ffffff')
    expect(titles[8]).toBe('#000000')
    expect(titles).toHaveLength(81)
  })

  it('picks white for text and for fill', async () => {
    const text = await openPicker(TEXT)
    swatch('#ffffff')!.click()
    await settle()
    expect(text.model.value).toBe('#ffffff')
    cleanup?.()

    const fill = await openPicker(FILL)
    swatch('#ffffff')!.click()
    await settle()
    expect(fill.model.value).toBe('#ffffff')
  })

  it('shows a visible None label on the fill picker that clears the fill', async () => {
    const fill = await openPicker({ ...FILL, modelValue: '#fde047' })
    const none = document.querySelector<HTMLButtonElement>('button[aria-label="No fill"]')!
    expect(none.textContent?.trim()).toBe('None')
    none.click()
    await settle()
    expect(fill.model.value).toBe('')
  })

  it('labels the text picker reset Default', async () => {
    await openPicker(TEXT)
    const reset = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Default text color"]',
    )!
    expect(reset.textContent?.trim()).toBe('Default')
  })

  it('shows no Recent row until a colour is picked', async () => {
    await openPicker()
    expect(document.querySelector('.sn-cp-recent')).toBeNull()
  })

  it('puts colours picked from the grid, hex box and + first in Recent', async () => {
    await openPicker(FILL)
    swatch('#fde047')!.click()
    await settle()
    cleanup?.()

    await openPicker(TEXT)
    expect(recentRow()).toEqual(['#fde047'])

    const hex = document.querySelector<HTMLInputElement>('.sn-cp-hex')!
    hex.value = '12AB34'
    hex.dispatchEvent(new Event('input'))
    hex.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    await settle()
    cleanup?.()

    await openPicker(TEXT)
    const custom = document.querySelector<HTMLInputElement>('input[type="color"]')!
    custom.value = '#00aaff'
    custom.dispatchEvent(new Event('input'))
    custom.dispatchEvent(new Event('change'))
    await settle()
    expect(recentRow()).toEqual(['#00aaff', '#12ab34', '#fde047'])
  })

  it('picks a colour from the Recent row', async () => {
    rememberColour('#12ab34')
    const fill = await openPicker(FILL)
    document.querySelector<HTMLButtonElement>('.sn-cp-recent .sn-cp-sw')!.click()
    await settle()
    expect(fill.model.value).toBe('#12ab34')
  })

  it('does not add None to Recent', async () => {
    await openPicker({ ...FILL, modelValue: '#fde047' })
    document.querySelector<HTMLButtonElement>('button[aria-label="No fill"]')!.click()
    await settle()
    expect(recentColours.value).toEqual([])
  })

  it('draws its check, reset and custom icons with lucide classes', async () => {
    await openPicker({ ...FILL, modelValue: '#fde047' })
    expect(swatch('#fde047')?.querySelector('.lucide-check')).not.toBeNull()
    expect(document.querySelector('button[aria-label="No fill"] .lucide-slash')).not.toBeNull()
    expect(document.querySelector('.sn-cp-iconbtn .lucide-plus')).not.toBeNull()
    expect(document.querySelector('.sn-cp-pop svg')).toBeNull()
  })

  it('translates the Custom colour tooltip', async () => {
    setCatalog({ 'Custom colour': 'Couleur perso' })
    try {
      const trigger = await openPicker()
      const texts = tooltipTexts(trigger.app)
      expect(texts).toContain('Couleur perso')
      expect(texts).not.toContain('Custom colour')
    } finally {
      setCatalog({})
    }
  })

  it('translates its default title and reset label', async () => {
    setCatalog({ Colour: 'Couleur', Default: 'Par défaut' })
    try {
      const root = document.createElement('div')
      document.body.append(root)
      const app = createApp({ setup: () => () => h(ColorPicker, { allowDefault: true }) })
      app.use(translationPlugin)
      app.mount(root)
      cleanup = () => {
        app.unmount()
        root.remove()
      }
      const trigger = root.querySelector<HTMLButtonElement>('.sn-cp-trigger')!
      expect(trigger.getAttribute('aria-label')).toBe('Couleur')
      trigger.click()
      await settle()
      expect(document.querySelector('button[aria-label="Par défaut"]')).not.toBeNull()
      expect(tooltipTexts(app)).toEqual(expect.arrayContaining(['Couleur', 'Par défaut']))
    } finally {
      setCatalog({})
    }
  })

  it('opens the custom input at a theme token fallback, light and dark', async () => {
    const root = document.documentElement
    const custom = () => document.querySelector<HTMLInputElement>('input[type="color"]')!.value
    try {
      root.style.setProperty('--surface-red-2', 'oklch(0.947 0.026 17.626)')
      await openPicker({ fallback: 'var(--surface-red-2)' })
      expect(custom()).toBe('#ffe7e7')
      cleanup?.()

      root.style.setProperty('--surface-red-2', 'oklch(0.333 0.082 22.544)')
      await openPicker({ fallback: 'var(--surface-red-2)' })
      expect(custom()).toBe('#592222')
    } finally {
      root.style.removeProperty('--surface-red-2')
    }
  })

  it('opens the custom input at the picked colour, not the fallback', async () => {
    await openPicker({ modelValue: '#12ab34', fallback: 'var(--surface-red-2)' })
    expect(document.querySelector<HTMLInputElement>('input[type="color"]')!.value).toBe('#12ab34')
  })

  it('opens from its own swatch button', async () => {
    const trigger = mountPicker()
    trigger.click()
    await settle()
    expect(document.querySelector('.sn-cp-pop')).not.toBeNull()
  })

  it('closes on the first Escape, with no swatch tooltip in the way', async () => {
    mountPicker().click()
    await settle()
    expect(document.querySelector('.sn-cp-sw[title="#f3f4f6"]')).not.toBeNull()

    const focused = document.activeElement ?? document.body
    focused.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settle()
    expect(document.querySelector('.sn-cp-pop')).toBeNull()
  })
})
