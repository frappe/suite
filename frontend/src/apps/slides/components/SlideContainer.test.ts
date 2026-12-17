import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, provide, ref, type App } from 'vue'

import SlideContainer from '@/apps/slides/components/SlideContainer.vue'
import { activeElementIds } from '@/apps/slides/stores/element'
import { slideIndex, slides } from '@/apps/slides/stores/slide'

vi.mock('@/apps/slides/utils/mediaUploads', () => ({ getAttachmentUrl: () => '' }))

vi.mock('@/apps/slides/composables/usePanAndZoom', async () => {
  const { ref } = await import('vue')
  return {
    usePanAndZoom: () => ({
      baseScale: ref(1),
      transform: ref(''),
      transformOrigin: ref(''),
      allowPanAndZoom: ref(false),
      isPanningOrZooming: ref(false),
    }),
  }
})

const FAILED_NOTE = "Couldn't load this slide. Reload to try again."

function clipboardEvent(type: 'copy' | 'cut' | 'paste') {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: { setData: vi.fn(), getData: () => '' },
  })
  return event
}

let app: App | null = null

async function drawnSlideText(compositePlaceholder?: string) {
  slides.value = [{ clientId: 'one', background: '#ffffffff', elements: [], compositePlaceholder }]
  slideIndex.value = 0
  const root = document.body.appendChild(document.createElement('div'))
  app = createApp(SlideContainer)
  app.mount(root)
  await nextTick()
  return root.textContent
}

describe('a linked presentation slide that stands in for its source', () => {
  afterEach(() => {
    app?.unmount()
    app = null
    document.body.replaceChildren()
    slides.value = []
  })

  it('says the slide could not load once the load really failed', async () => {
    expect(await drawnSlideText('failed')).toContain(FAILED_NOTE)
  })

  it.each(['loading', 'unreadable', undefined])('says nothing when it is %s', async (status) => {
    expect(await drawnSlideText(status)).not.toContain(FAILED_NOTE)
  })
})

describe('clipboard handling in a call', () => {
  afterEach(() => {
    app?.unmount()
    app = null
    document.body.replaceChildren()
    slides.value = []
    activeElementIds.value = []
  })

  it('leaves clipboard events to the meeting until the focused surface owns the keyboard', async () => {
    slides.value = [{ clientId: 'one', background: '#ffffffff', elements: [] }]
    slideIndex.value = 0
    activeElementIds.value = ['e1']
    const ownsKeyboard = ref(false)
    const root = document.body.appendChild(document.createElement('div'))
    app = createApp({
      setup: () => {
        provide('ownsKeyboard', () => ownsKeyboard.value)
        return () => h(SlideContainer)
      },
    })
    app.mount(root)
    await nextTick()

    for (const type of ['copy', 'cut', 'paste'] as const) {
      const outside = clipboardEvent(type)
      document.body.dispatchEvent(outside)
      expect(outside.defaultPrevented, `${type} outside`).toBe(false)
    }

    ownsKeyboard.value = true
    for (const type of ['copy', 'cut', 'paste'] as const) {
      const inside = clipboardEvent(type)
      document.body.dispatchEvent(inside)
      expect(inside.defaultPrevented, `${type} inside`).toBe(true)
    }
  })
})
