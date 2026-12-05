import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

import MeetRoomPicker from '@/apps/calendar/components/MeetRoomPicker.vue'

vi.mock('frappe-ui', async () => {
  const { default: Combobox } =
    await import('../../../../../node_modules/frappe-ui/src/components/Combobox/Combobox.vue')
  const { defineComponent, h } = await import('vue')
  return {
    Combobox,
    Button: defineComponent({
      props: { label: String },
      emits: ['click'],
      setup:
        (props, { emit }) =>
        () =>
          h('button', { type: 'button', onClick: () => emit('click') }, props.label),
    }),
  }
})

vi.mock('@/apps/meet', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    NewMeetDialog: defineComponent({
      props: { open: Boolean, join: Boolean, initialTitle: String },
      emits: ['created', 'update:open'],
      setup:
        (props, { emit }) =>
        () =>
          props.open
            ? h(
                'button',
                {
                  type: 'button',
                  'data-new-meet': props.initialTitle,
                  'data-join': String(props.join),
                  onClick: () => {
                    emit('update:open', false)
                    emit('created', {
                      code: 'sales-sync',
                      url: 'https://suite.test/meet/sales-sync',
                    })
                  },
                },
                'Create',
              )
            : null,
    }),
  }
})

const translate = (text: string, values: unknown[] = []) =>
  text.replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)]))
vi.stubGlobal('__', translate)
Element.prototype.scrollIntoView = () => {}

type Room = { room: string; title: string | null; meeting_url: string }
const TEAM: Room = { room: 'team', title: null, meeting_url: 'https://suite.test/meet/team' }
const SALES: Room = {
  room: 'sales-sync',
  title: 'Sales sync',
  meeting_url: 'https://suite.test/meet/sales-sync',
}

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
})

const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await nextTick()
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

function mountPicker() {
  const rooms = ref<Room[]>([TEAM])
  const picked = new Array<string | null>()
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    setup: () => () =>
      h(MeetRoomPicker, {
        rooms: rooms.value,
        label: 'New link',
        onPick: (url: string | null) => picked.push(url),
      }),
  })
  app.config.globalProperties.__ = translate
  app.mount(root)
  cleanup = () => {
    app.unmount()
    root.remove()
  }
  const search = async (query: string) => {
    const box = document.querySelector<HTMLInputElement>('input[placeholder="Search meets"]')!
    box.value = query
    box.dispatchEvent(new Event('input', { bubbles: true }))
    await settle()
  }
  const option = (text: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((row) =>
      row.textContent?.includes(text),
    )
  return { root, rooms, picked, search, option }
}

describe('the Meet room picker', () => {
  it('opens New meet with the searched name and picks the room once it is listed', async () => {
    const picker = mountPicker()
    picker.root.querySelector<HTMLElement>('[data-meet-picker]')!.click()
    await settle()

    expect(picker.option('Create a meet')).toBeTruthy()
    await picker.search('team')
    expect(picker.option('Create')).toBeUndefined()

    await picker.search('Sales sync')
    picker.option('Create “Sales sync”')!.click()
    await settle()
    const dialog = document.querySelector<HTMLElement>('[data-new-meet]')!
    expect(dialog.dataset.newMeet).toBe('Sales sync')
    expect(dialog.dataset.join).toBe('false')
    dialog.click()
    await settle()
    expect(picker.picked).toEqual([])

    picker.rooms.value = [SALES, TEAM]
    await settle()
    expect(picker.picked).toEqual([SALES.meeting_url])
  })
})
