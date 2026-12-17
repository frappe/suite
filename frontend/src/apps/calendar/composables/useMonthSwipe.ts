import { computed, onUnmounted, reactive, ref, type Ref } from 'vue'

import { createSwipeGesture, dragHeading, type SwipeOffset } from '@/platform/swipe-gesture'

const SLIDE_MS = 180

export const MONTH_GUTTER = 32

/**
 * Swipes a month grid sideways a month at a time. The grid renders its
 * neighbours at `offset * (100% + MONTH_GUTTER px)` and binds `slideStyle` and
 * the touch handlers; a committed swipe slides one page over, then calls
 * `page` once the slide ends.
 *
 * @param box The element whose width is one page.
 * @param page Moves the shown month by one, after the slide.
 * @returns `heading` is where a drag past the commit share is heading, for a
 *   title that should follow the finger.
 */
export function useMonthSwipe(
  box: Readonly<Ref<HTMLElement | null | undefined>>,
  page: (offset: SwipeOffset) => void,
) {
  const gesture = createSwipeGesture()
  const heading = ref<SwipeOffset | 0>(0)
  const slide = reactive({ dx: 0, moving: false })
  let settle: ReturnType<typeof setTimeout> | undefined
  onUnmounted(() => clearTimeout(settle))

  const slideStyle = computed(() =>
    slide.dx || slide.moving
      ? {
          transform: `translateX(${slide.dx}px)`,
          transition: slide.moving ? `transform ${SLIDE_MS}ms ease-out` : 'none',
        }
      : undefined,
  )
  const slideTo = (dx: number, then?: () => void) => {
    slide.moving = true
    slide.dx = dx
    clearTimeout(settle)
    settle = setTimeout(() => {
      slide.moving = false
      then?.()
    }, SLIDE_MS)
  }
  const width = () => box.value?.clientWidth || window.innerWidth

  const onTouchStart = (e: TouchEvent) => {
    const touch = e.touches[0]
    if (slide.moving || !touch) return gesture.cancel()
    gesture.start(touch.screenX, touch.screenY, performance.now(), e.touches.length)
  }
  const onTouchMove = (e: TouchEvent) => {
    const touch = e.touches[0]
    if (!touch) return
    const { phase, dx } = gesture.move(touch.screenX, touch.screenY, performance.now())
    if (phase !== 'drag') return
    slide.dx = dx
    heading.value = dragHeading(dx, width())
    if (e.cancelable) e.preventDefault()
  }
  const onTouchEnd = (e: TouchEvent) => {
    const touch = e.changedTouches[0]
    const offset = touch ? gesture.end(touch.screenX, performance.now(), width()) : null
    heading.value = offset ?? 0
    if (offset === null) return slide.dx && slideTo(0)
    slideTo(-offset * (width() + MONTH_GUTTER), () => {
      heading.value = 0
      page(offset)
      slide.dx = 0
    })
  }
  const onTouchCancel = () => {
    gesture.cancel()
    heading.value = 0
    if (slide.dx) slideTo(0)
  }

  return { heading, slideStyle, onTouchStart, onTouchMove, onTouchEnd, onTouchCancel }
}
