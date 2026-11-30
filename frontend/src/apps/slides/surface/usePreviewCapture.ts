import { onScopeDispose, type ShallowRef } from 'vue'

import { api, client } from '@/api'
import { inReadonlyMode } from '@/apps/slides/stores/presentation'
import { slides } from '@/apps/slides/stores/slide'
import type { RequestContext } from '@/platform/transport'

const PREVIEW_DELAY_MS = 5_000
export const PREVIEW_WIDTH = 960
export const PREVIEW_HEIGHT = 540
const DRAW_TIMEOUT_MS = 5_000
const IMAGE_DATA_URL = /^data:(image\/[\w.+-]+);base64,(.+)$/

interface PreviewCaptureOptions {
  node: string
  context?: RequestContext
  target: Readonly<ShallowRef<HTMLElement | null>>
}

export function usePreviewCapture(options: PreviewCaptureOptions) {
  let sentSlide: string | null = null
  let capturing = false
  let timer: number | undefined
  let cancels = 0

  const writes = () => !inReadonlyMode.value

  function captureAfterPause() {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void capture(), PREVIEW_DELAY_MS)
  }

  function cancelCapture() {
    window.clearTimeout(timer)
    cancels++
  }

  onScopeDispose(() => window.clearTimeout(timer))

  async function capture() {
    const slide = firstSlide()
    const element = options.target.value
    if (capturing || !slide || slide === sentSlide || !element?.isConnected || !writes()) return
    capturing = true
    const cancelsAtStart = cancels
    try {
      const picture = IMAGE_DATA_URL.exec(await draw(element))
      if (!picture || !writes() || cancels !== cancelsAtStart) return
      const [, mime, image] = picture
      await client.mutation(
        api.drive.nodes.setPreview,
        { node: options.node, image, mime },
        { context: options.context, silent: true },
      )
      sentSlide = slide
    } catch (error) {
      console.warn('Could not update the presentation preview', error)
    } finally {
      capturing = false
    }
  }

  return { captureAfterPause, cancelCapture }
}

function firstSlide(): string | null {
  const slide = slides.value[0]
  return slide ? JSON.stringify({ background: slide.background, elements: slide.elements }) : null
}

async function draw(element: HTMLElement): Promise<string> {
  const { domToWebp } = await import('modern-screenshot')
  return domToWebp(element, {
    width: PREVIEW_WIDTH,
    height: PREVIEW_HEIGHT,
    scale: 1,
    backgroundColor: '#ffffff',
    quality: 0.86,
    timeout: DRAW_TIMEOUT_MS,
  })
}
