import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'

import SettingsListRow from './SettingsListRow.vue'

const screen = vi.hoisted(() => ({ phone: false }))
vi.mock('@/composables/useScreenSize', async () => {
  const { ref } = await import('vue')
  return { useScreenSize: () => ({ isMobile: ref(screen.phone) }) }
})
vi.mock('frappe-ui', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    // The phone's menu: drawn while open, its rows as buttons
    BottomSheet: defineComponent({
      props: { open: Boolean },
      setup:
        (props, { slots }) =>
        () =>
          props.open ? h('div', { 'data-sheet': '' }, slots.default?.()) : null,
    }),
    Button: defineComponent({
      inheritAttrs: false,
      setup:
        (_, { attrs }) =>
        () =>
          h('button', { 'aria-label': attrs['aria-label'] }),
    }),
    Switch: { render: () => null },
  }
})
// The computer's menu: its trigger, the "…"
vi.mock('@/platform/feedback', () => ({
  Dropdown: defineComponent({
    setup:
      (_, { slots }) =>
      () =>
        h('div', slots.default?.()),
  }),
}))
vi.stubGlobal('__', (text: string, values: string[] = []) =>
  text.replace(/\{(\d+)\}/g, (_, i) => values[Number(i)]),
)

let unmount: (() => void) | undefined
afterEach(() => unmount?.())

function mountRow() {
  const opened: string[] = []
  const root = document.body.appendChild(document.createElement('div'))
  const app = createApp(
    defineComponent({
      setup: () => () =>
        h(
          SettingsListRow,
          {
            title: 'Work',
            options: [
              { label: 'Edit', onClick: () => opened.push('edit') },
              { label: 'Delete', onClick: () => opened.push('delete') },
            ],
            onOpen: () => opened.push('open'),
          },
          () => h('span', 'Work'),
        ),
    }),
  )
  app.mount(root)
  unmount = () => {
    app.unmount()
    root.remove()
  }
  const row = root.querySelector<HTMLButtonElement>('button')!
  return { root, row, opened }
}

describe('a settings list row', () => {
  it('opens its item on a click on a computer, with the rest behind its "…"', () => {
    screen.phone = false
    const { root, row, opened } = mountRow()
    expect(root.querySelector('[aria-label="Work options"]')).not.toBeNull()
    row.click()
    expect(opened).toEqual(['open'])
  })

  it('offers everything in a sheet on a tap on a phone, with no "…" beside it', async () => {
    screen.phone = true
    const { root, row, opened } = mountRow()
    expect(root.querySelector('[aria-label="Work options"]')).toBeNull()
    row.click()
    await nextTick()
    expect(opened).toEqual([])
    const sheet = root.querySelector('[data-sheet]')!
    expect(Array.from(sheet.querySelectorAll('button')).map((b) => b.textContent)).toEqual([
      'Edit',
      'Delete',
    ])
  })
})
