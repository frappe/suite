import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/apps/slides/utils/mediaUploads', () => ({ getAttachmentUrl: () => '' }))
vi.mock('@/apps/slides/router', () => ({
  router: { replace: vi.fn(), currentRoute: { value: { params: {} } } },
}))

const { slides, slideIndex } = await import('./slide')
const { applyReverseTransition } = await import('./presentation')
const { isMagicMoveStep, playStep, resetSlideShowState } = await import('./slideshow')

const rect = { type: 'shape', shapeType: 'rect', left: 0, top: 0, width: 10, height: 10 }

// the element as the slideshow draws it, with a video partway through; the editor's
// canvas behind the show draws it too, still at the start
function showVideo(id: string, currentTime: number) {
  const drawn = `<div data-index="${id}"><video></video></div>`
  document.body.innerHTML = `${drawn}<div data-slideshow>${drawn}</div>`
  const video = document.querySelector<HTMLVideoElement>('[data-slideshow] video')!
  Object.defineProperties(video, {
    currentTime: { value: currentTime, writable: true },
    paused: { value: true },
  })
  return video
}

describe('a Magic Move step', () => {
  beforeEach(() => {
    // jsdom has no CSS object
    vi.stubGlobal('CSS', { escape: (id: string) => id })
    applyReverseTransition.value = false
    slideIndex.value = 0
  })

  afterEach(() => {
    document.body.innerHTML = ''
    Reflect.deleteProperty(document, 'startViewTransition')
    vi.unstubAllGlobals()
  })

  it.each([
    ['plays on in the same file', 'clip.mp4', 7],
    ['starts over in a different file', 'other.mp4', 0],
  ])('moves a video that %s', async (_, laterSrc, expected) => {
    slides.value = [
      {
        transition: 'Magic Move',
        transitionDuration: '1',
        elements: [{ ...rect, id: 'a', type: 'video', src: 'clip.mp4' }],
      },
      // a copy of the earlier video, so the two pair whatever file each plays
      { elements: [{ ...rect, id: 'b', refId: 'a', type: 'video', src: laterSrc }] },
    ]
    showVideo('a', 7)

    let later: HTMLVideoElement | undefined
    await playStep(0, 1, () => {
      later = showVideo('b', 0)
    })

    expect(later?.currentTime).toBe(expected)
  })

  it('leaves the slide to a step that came after it', async () => {
    slides.value = [
      { transition: 'Magic Move', transitionDuration: '1', elements: [{ ...rect, id: 'a' }] },
      { elements: [{ ...rect, id: 'b' }] },
      { elements: [] },
    ]
    let morph: (() => Promise<void>) | undefined
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    Object.assign(document, {
      startViewTransition: (update: () => Promise<void>) => {
        morph = update
        return { ready: new Promise(() => {}), finished: new Promise(() => {}) }
      },
    })

    void playStep(0, 1, () => {
      slideIndex.value = 1
    })
    await vi.waitFor(() => expect(morph).toBeDefined())
    // Escape before the browser runs the morph's update
    resetSlideShowState()
    await morph?.()

    expect(slideIndex.value).toBe(0)
  })

  it.each([
    ['Safari', 'GestureEvent'],
    ['Firefox', 'mozInnerScreenX'],
  ])('cuts in %s', async (_, engineOnly) => {
    slides.value = [
      { transition: 'Magic Move', transitionDuration: '1', elements: [{ ...rect, id: 'a' }] },
      { elements: [{ ...rect, id: 'b' }] },
    ]
    const startViewTransition = vi.fn()
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    vi.stubGlobal(engineOnly, {})
    Object.assign(document, { startViewTransition })

    await playStep(0, 1, () => {
      slideIndex.value = 1
    })

    expect(startViewTransition).not.toHaveBeenCalled()
    expect(slideIndex.value).toBe(1)
  })

  it('cuts when a two-slide loop starts over', async () => {
    slides.value = [
      { transition: 'Magic Move', transitionDuration: '1', elements: [{ ...rect, id: 'a' }] },
      { elements: [{ ...rect, id: 'b' }] },
    ]

    await playStep(1, 0, () => {
      slideIndex.value = 0
    })

    expect(isMagicMoveStep.value).toBe(false)
  })
})
