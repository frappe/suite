import { fromAny } from '@total-typescript/shoehorn'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Ref } from 'vue'

vi.mock('@/apps/slides/utils/mediaUploads', () => ({ getAttachmentUrl: () => '' }))
vi.mock('@/apps/slides/router', () => ({ router: { replace: () => Promise.resolve() } }))

const elementStore = await import('./element')
const { measureHTMLList } = elementStore
const addTextElement = fromAny<
  (text: string, position: null | undefined, contentHTML?: string) => Promise<void>,
  unknown
>(elementStore.addTextElement)
const { slides: storeSlides, slideBounds, slideIndex } = await import('./slide')
const slides = fromAny<
  Ref<(Record<string, unknown> & { elements: Record<string, unknown>[] })[]>,
  unknown
>(storeSlides)
const { useCommandHistory } = await import('@/apps/slides/composables/useCommandHistory')
const { actionOrder, actions, setCommandHistory } = await import('./historyMeta')

const appended: HTMLElement[] = []
const originalAppend = document.body.appendChild.bind(document.body)

beforeEach(() => {
  appended.length = 0
  vi.spyOn(document.body, 'appendChild').mockImplementation((node) => {
    if (node instanceof HTMLElement) appended.push(node)
    return originalAppend(node)
  })
  setCommandHistory(useCommandHistory(slides, { actionOrder, actions }))
  slides.value = [{ clientId: 'c1', background: '#ffffff', elements: [] }]
  slideIndex.value = 0
  Object.assign(slideBounds, { width: 960, height: 540, scale: 1 })
})

afterEach(() => {
  vi.restoreAllMocks()
})

const MALICIOUS = '<p>Hello<img src="x" onerror="alert(1)"></p><script>alert(2)</script>'

describe('measurement HTML sanitization', () => {
  it('keeps executable markup out of the measuring element', () => {
    measureHTMLList([MALICIOUS])

    expect(appended).toHaveLength(1)
    expect(appended[0].innerHTML).toBe('<p>Hello</p>')
    expect(appended[0].querySelector('img')).toBeNull()
    expect(appended[0].querySelector('script')).toBeNull()
  })

  it.each([
    ['svg onload', '<p>Hello</p><svg onload="alert(1)"><circle /></svg>'],
    ['javascript link', '<p><a href="javascript:alert(1)">click</a></p>'],
    ['iframe', '<p>Hello</p><iframe src="javascript:alert(1)"></iframe>'],
  ])('strips %s from measured HTML', (_name, payload) => {
    measureHTMLList([payload])

    expect(appended).toHaveLength(1)
    expect(appended[0].querySelector('svg, a, iframe, script, img')).toBeNull()
    expect(appended[0].innerHTML).not.toMatch(/onload|onerror|javascript:/i)
  })

  it('sanitizes content measured while adding a text element', async () => {
    await addTextElement('ignored', null, MALICIOUS)

    expect(appended).toHaveLength(1)
    expect(appended[0].innerHTML).toBe('<p>Hello</p>')
    expect(appended[0].innerHTML).not.toContain('onerror')
  })

  it('keeps the styled markup generated for new text measurable', async () => {
    await addTextElement('Hello', undefined)

    expect(appended).toHaveLength(1)
    expect(appended[0].innerHTML).toContain('<p')
    expect(appended[0].innerHTML).toContain('text-align: center')
    expect(appended[0].innerHTML).toContain('font-size: 28px')
  })
})
