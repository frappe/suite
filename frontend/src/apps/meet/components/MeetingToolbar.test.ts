import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive, type App } from 'vue'

import MeetingToolbar from './MeetingToolbar.vue'

const device = vi.hoisted(() => ({ canScreenShare: true }))

vi.mock('../utils/device', () => ({
  canScreenShare: () => device.canScreenShare,
  getPlatform: () => 'linux',
}))
vi.mock('../composables/useResponsiveGrid', async () => {
  const { ref } = await import('vue')
  return { useResponsiveGrid: () => ({ isMobile: ref(false) }) }
})
vi.mock('frappe-ui', async () => {
  const { defineComponent, h } = await import('vue')
  return {
    Button: defineComponent({
      inheritAttrs: false,
      props: {
        label: String,
        tooltip: String,
        icon: String,
        iconLeft: String,
        disabled: Boolean,
      },
      emits: ['click'],
      setup(props, { attrs, emit, slots }) {
        return () =>
          h(
            'button',
            {
              ...attrs,
              type: 'button',
              disabled: props.disabled || undefined,
              onClick: (event: MouseEvent) => {
                if (!props.disabled) emit('click', event)
              },
            },
            [slots.icon?.(), props.label],
          )
      },
    }),
    Dropdown: defineComponent({
      inheritAttrs: false,
      props: {
        options: { type: Array, default: () => [] },
        open: { type: Boolean, default: false },
      },
      emits: ['update:open'],
      setup(props, { slots, emit }) {
        const isOption = (
          value: unknown,
        ): value is { label: string; disabled?: boolean; onClick?: () => void } => {
          if (!value || typeof value !== 'object') return false
          if (!('label' in value) || typeof value.label !== 'string') return false
          return !('onClick' in value) || typeof value.onClick === 'function'
        }
        return () => {
          const options = Array.isArray(props.options) ? props.options.filter(isOption) : []
          return h('div', [
            h('div', { onClickCapture: () => emit('update:open', !props.open) }, slots.default?.()),
            ...options.map((option) =>
              h(
                'button',
                {
                  type: 'button',
                  disabled: option.disabled,
                  onClick: () => {
                    emit('update:open', false)
                    option.onClick?.()
                  },
                },
                option.label,
              ),
            ),
          ])
        }
      },
    }),
    Dialog: defineComponent({
      props: ['open', 'title', 'size'],
      setup: () => () => null,
    }),
  }
})
vi.mock('./MeetingInfoPopover.vue', () => ({
  default: {
    props: ['open', 'meetingId', 'showTooltip', 'allowEncryption'],
    emits: ['update:open'],
    setup: () => () => null,
  },
}))
vi.mock('./MeetingInfoContent.vue', async () => {
  const { defineComponent } = await import('vue')
  return { default: defineComponent({ setup: () => () => null }) }
})
vi.mock('./ReactionPicker.vue', async () => {
  const { h } = await import('vue')
  return {
    default: {
      props: ['isOpen'],
      emits: ['select', 'update:open'],
      setup(_props: unknown, { slots }: { slots: { trigger?: () => unknown } }) {
        return () => h('div', slots.trigger?.())
      },
    },
  }
})
vi.mock('./settings/SettingsDialog.vue', async () => {
  const { defineComponent } = await import('vue')
  return {
    default: defineComponent({
      props: ['open', 'meetingId', 'isPreview', 'enableEncryptionForNextCall'],
      emits: ['update:open', 'device-changed'],
      setup: () => () => null,
    }),
  }
})

interface ToolbarProps {
  isChatOpen: boolean
  isMicOn: boolean
  isCameraOn: boolean
  isScreenSharing: boolean
  areCaptionsAvailable: boolean
  canShareDocument: boolean
  focused: boolean
  headerHeld: boolean
}

let app: App | null = null
let root: HTMLElement | null = null
let emitted: string[] = []

beforeEach(() => {
  device.canScreenShare = true
  emitted = []
})

afterEach(() => {
  app?.unmount()
  app = null
  root?.remove()
  root = null
  document.body
    .querySelectorAll('[data-content-share], [data-content-share-document]')
    .forEach((element) => element.remove())
  vi.useRealTimers()
})

function mountToolbar(overrides: Partial<ToolbarProps> = {}) {
  const props = reactive<ToolbarProps>({
    isChatOpen: false,
    isMicOn: true,
    isCameraOn: true,
    isScreenSharing: false,
    areCaptionsAvailable: false,
    canShareDocument: false,
    focused: false,
    headerHeld: false,
    ...overrides,
  })
  const host = document.createElement('div')
  document.body.append(host)
  root = host
  app = createApp({
    setup: () => () =>
      h(MeetingToolbar, {
        ...props,
        'onToggle-screen-share': () => emitted.push('toggle-screen-share'),
        onShareDocument: () => emitted.push('share-document'),
        'onVisibility-change': (visible: boolean) => emitted.push(`visibility:${visible}`),
      }),
  })
  app.use(createPinia())
  app.mount(host)
  return { root: host, props }
}

function isHidden(host: HTMLElement) {
  const toolbar = host.querySelector<HTMLElement>('[role="toolbar"]')
  const wrapper = toolbar?.parentElement?.parentElement
  if (!wrapper) throw new Error('The toolbar is missing')
  return wrapper.classList.contains('h-0')
}

function button(host: HTMLElement, label: string) {
  const found = [...host.querySelectorAll<HTMLButtonElement>('button')].find(
    (element) => element.textContent?.trim() === label,
  )
  if (!found) throw new Error(`No button named ${label}`)
  return found
}

describe('the meeting toolbar while presenting', () => {
  it('keeps Share a document beside Stop sharing screen while the screen is shared', () => {
    const { root: host } = mountToolbar({ canShareDocument: true, isScreenSharing: true })
    const labels = [...host.querySelectorAll('button')].map((element) =>
      element.textContent?.trim(),
    )
    expect(labels).toContain('Stop sharing screen')
    expect(labels).toContain('Share a document')
    expect(labels).not.toContain('Toggle screen share')
    expect(labels.indexOf('Stop sharing screen')).toBeLessThan(labels.indexOf('Share a document'))

    button(host, 'Stop sharing screen').click()
    button(host, 'Share a document').click()
    expect(emitted).toEqual(['toggle-screen-share', 'share-document'])
  })

  it('keeps the muted pause look on Present while the screen is shared', () => {
    const { root: host } = mountToolbar({ canShareDocument: true, isScreenSharing: true })
    const present = button(host, 'Present')
    expect(present.querySelector('.text-ink-red-7')).not.toBeNull()
    expect(present.querySelector('svg')?.getAttribute('viewBox')).toBe('100 40 18 18')
  })
})

const MENUS: ReadonlyArray<readonly [string, Partial<ToolbarProps>]> = [
  ['More options', {}],
  ['Present', { canShareDocument: true, isScreenSharing: true }],
]

describe('revealing the toolbar in focus mode', () => {
  it('stays up when the pointer leaves but keyboard focus is still inside, and hides after focus leaves', async () => {
    vi.useFakeTimers()
    const { root: host } = mountToolbar({ focused: true })
    const toolbar = host.querySelector<HTMLElement>('[role="toolbar"]')!
    const first = toolbar.querySelector('button')!
    await vi.advanceTimersByTimeAsync(3000)
    expect(isHidden(host)).toBe(true)

    toolbar.dispatchEvent(new MouseEvent('mouseenter'))
    await nextTick()
    expect(isHidden(host)).toBe(false)

    first.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    await nextTick()
    toolbar.dispatchEvent(new MouseEvent('mouseleave'))
    await vi.advanceTimersByTimeAsync(3000)
    expect(isHidden(host)).toBe(false)

    first.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }))
    await vi.advanceTimersByTimeAsync(3000)
    expect(isHidden(host)).toBe(true)
  })

  it.each(MENUS)('stays up while the %s menu is open', async (label, overrides) => {
    vi.useFakeTimers()
    const { root: host } = mountToolbar({ focused: true, ...overrides })
    button(host, label).click()
    await nextTick()
    await vi.advanceTimersByTimeAsync(3000)
    expect(isHidden(host)).toBe(false)

    button(host, label).click()
    await nextTick()
    await vi.advanceTimersByTimeAsync(3000)
    expect(isHidden(host)).toBe(true)
  })

  it('stays up while the header is held', async () => {
    vi.useFakeTimers()
    const { root: host, props } = mountToolbar({ focused: true })
    await vi.advanceTimersByTimeAsync(3000)
    expect(isHidden(host)).toBe(true)

    props.headerHeld = true
    await nextTick()

    expect(isHidden(host)).toBe(false)
  })

  it('does not come back for Mod+D or Mod+E while the shared document owns the keyboard', async () => {
    vi.useFakeTimers()
    const { root: host } = mountToolbar({ focused: true })
    const share = document.createElement('div')
    share.dataset.contentShareDocument = 'share-1'
    const outside = document.createElement('button')
    document.body.append(share, outside)
    await vi.advanceTimersByTimeAsync(3000)
    expect(isHidden(host)).toBe(true)

    share.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true }),
    )
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'e', ctrlKey: true, bubbles: true }),
    )
    await nextTick()
    expect(isHidden(host)).toBe(true)

    outside.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true }),
    )
    await nextTick()
    expect(isHidden(host)).toBe(false)
    share.remove()
    outside.remove()
  })
})
