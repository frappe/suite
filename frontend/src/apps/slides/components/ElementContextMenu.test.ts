import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'

import ElementContextMenu from '@/apps/slides/components/ElementContextMenu.vue'
import { activeElementIds, focusElementId } from '@/apps/slides/stores/element'
import { slideIndex, slides } from '@/apps/slides/stores/slide'

vi.mock('frappe-ui', () => ({
  ContextMenu: {
    props: ['options'],
    setup(_: unknown, { slots }: { slots: { default?: () => unknown } }) {
      return () => slots.default?.()
    },
  },
  toast: { error: vi.fn(), success: vi.fn() },
}))

vi.mock('@/apps/slides/utils/mediaUploads', () => ({ getAttachmentUrl: () => '' }))

let app: App | null = null

describe('ElementContextMenu', () => {
  afterEach(() => {
    app?.unmount()
    app = null
    document.body.replaceChildren()
    slides.value = []
    activeElementIds.value = []
    focusElementId.value = null
  })

  it('selects an unselected shape when right-clicking an SVG child element', async () => {
    slides.value = [
      {
        clientId: 'slide-1',
        background: '#ffffffff',
        elements: [{ id: 'shape-1', type: 'shape', shapeType: 'rectangle' }],
      },
    ]
    slideIndex.value = 0
    activeElementIds.value = []

    const menuRef = ref<InstanceType<typeof ElementContextMenu> | null>(null)
    const root = document.body.appendChild(document.createElement('div'))
    app = createApp({
      setup: () => () =>
        h(
          'div',
          {
            onContextmenuCapture: (event: MouseEvent) => menuRef.value?.handleContextMenu(event),
          },
          [
            h(ElementContextMenu, { ref: menuRef }, () =>
              h('div', { 'data-index': 'shape-1' }, [h('svg', [h('rect')])]),
            ),
          ],
        ),
    })
    app.mount(root)
    await nextTick()

    const rect = root.querySelector('rect')!
    rect.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))

    expect(activeElementIds.value).toEqual(['shape-1'])
  })
})
