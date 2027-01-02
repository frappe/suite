<template>
  <div
    ref="root"
    data-slideshow
    tabindex="-1"
    class="fixed inset-0 z-50 overflow-clip bg-black outline-none"
    :class="{ 'slideshow-hide-cursor': cursorHidden }"
  >
    <div class="flex h-screen w-full items-center justify-center" :style="slideContainerStyles">
      <div
        v-if="showSlideshowEndScreen"
        class="flex h-full w-full items-center justify-center bg-black"
        @click="endSlideShow()"
      >
        <SlideshowEndScreen @restart-slide-show="changeSlideInSlideshow(0)" />
      </div>

      <div v-else>
        <Transition
          @before-enter="beforeSlideEnter"
          @enter="slideEnter"
          @before-leave="beforeSlideLeave"
          @leave="slideLeave"
        >
          <div
            :key="slideIndex"
            :style="slideStyles"
            @click="changeSlideInSlideshow(slideIndex + 1)"
          >
            <SlideElement
              v-for="element in shownSlide?.elements"
              :key="`slideshow-${getElementKey(element)}`"
              mode="slideshow"
              :element="element"
              :data-index="element.id"
              :style="morphStyle(element)"
            />
          </div>
        </Transition>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useKeyboardShortcut } from 'frappe-ui'
import { computed, onMounted, onUnmounted, provide, ref, watch, watchEffect } from 'vue'

import SlideElement from '@/apps/slides/components/SlideElement.vue'
import SlideshowEndScreen from '@/apps/slides/components/SlideshowEndScreen.vue'
import { useBrowserZoomGuard } from '@/apps/slides/composables/useBrowserZoomGuard'
import { resetFocus } from '@/apps/slides/stores/element'
import {
  applyReverseTransition,
  inReadonlyMode,
  pageTitle,
} from '@/apps/slides/stores/presentation'
import { currentSlide, setSlideIndex, slideIndex, slides } from '@/apps/slides/stores/slide'
import {
  cancelAdvance,
  changeSlideInSlideshow,
  endSlideShow,
  exitFullscreen,
  inSlideShowMode,
  isMagicMoveStep,
  performNextStep,
  performPreviousStep,
  playStep,
  prefetchNextSlide,
  releaseVideoWarmers,
  releaseWakeLock,
  requestFullscreen,
  requestWakeLock,
  resetSlideShowState,
  scheduleAdvance,
  shownSlide,
  showSlideshowEndScreen,
  transitionNames,
} from '@/apps/slides/stores/slideshow'
import { getTransitionKey } from '@/apps/slides/stores/transition'
import type { SlideElementData } from '@/apps/slides/types'
import { usePageTitle } from '@/platform/page-meta'

type TransitionHook = 'beforeEnter' | 'enter' | 'beforeLeave' | 'leave'

interface TransitionHookStyle {
  transform?: string | [string, string]
  transition?: string
  opacity?: number
}

type TransitionDefinition = Record<TransitionHook, TransitionHookStyle>

const props = defineProps<{
  activeSlideId: number
}>()

const root = ref<HTMLDivElement | null>(null)
const transition = ref('none')
const transform = ref('')
const opacity = ref<number | undefined>(1)
const windowWidth = ref(window.innerWidth)
const windowHeight = ref(window.innerHeight)

const clipPath = computed(() => {
  if (!inSlideShowMode.value) return 'none'
  const slideHeight = 540 * (windowWidth.value / 960)
  const inset = Math.max(0, (windowHeight.value - slideHeight) / 2)
  return `inset(${inset}px 0px ${inset}px 0px)`
})

const getElementKey = (element: SlideElementData) => getTransitionKey(element)

function morphStyle(element: SlideElementData) {
  return {
    viewTransitionName: transitionNames.value.get(element.id),
    viewTransitionClass: element.type,
  }
}

const cursorHidden = ref(true)

const slideStyles = computed(() => {
  const widthScale = windowWidth.value / 960

  const baseStyles = {
    width: '960px',
    height: '540px',
    overflow: 'hidden',
    backgroundColor: shownSlide.value?.background || '#ffffff',
  }

  return {
    ...baseStyles,
    transform: `${transform.value} scale(${widthScale})`,
    opacity: opacity.value,
    transition: transition.value,
  }
})

const transitionMap = computed<{
  'Slide In'?: TransitionDefinition
  Fade?: TransitionDefinition
}>(() => {
  if (!currentSlide.value) return {}
  return {
    'Slide In': {
      beforeEnter: {
        transform: ['translateX(100%)', 'translateX(-100%)'],
        transition: 'none',
      },
      enter: {
        transform: 'translateX(0)',
        transition: `transform ${currentSlide.value.transitionDuration}s ease-out`,
      },
      beforeLeave: {
        transition: 'none',
      },
      leave: {
        transform: ['translateX(100%)', 'translateX(-100%)'],
        transition: `transform ${currentSlide.value.transitionDuration}s ease-out`,
      },
    },
    Fade: {
      beforeEnter: {
        opacity: 0,
      },
      enter: {
        transition: `opacity ${currentSlide.value.transitionDuration}s`,
      },
      beforeLeave: {},
      leave: {
        transition: `opacity ${currentSlide.value.transitionDuration}s`,
        opacity: 0,
      },
    },
  }
})

const applyTransitionStyles = (hook: TransitionHook) => {
  const name = currentSlide.value?.transition
  if (name !== 'Slide In' && name !== 'Fade') return
  const styles = transitionMap.value[name]?.[hook]
  if (!styles) return

  let transformVal = styles.transform
  if (transformVal && Array.isArray(transformVal)) {
    transformVal = applyReverseTransition.value ? transformVal[1] : transformVal[0]
  }

  transform.value = transformVal || transform.value
  transition.value = styles.transition || transition.value
  opacity.value = styles.opacity
}

const beforeSlideEnter = (_el: Element) => {
  if (!currentSlide.value.transition || isMagicMoveStep.value) {
    return
  }

  applyTransitionStyles('beforeEnter')
}

const slideEnter = (el: Element, done: () => void) => {
  if (!currentSlide.value.transition || isMagicMoveStep.value) {
    done()
    return
  }

  if (el instanceof HTMLElement) void el.offsetWidth
  applyTransitionStyles('enter')
  done()
}

const beforeSlideLeave = (_el: Element) => {
  if (!currentSlide.value.transition || isMagicMoveStep.value) {
    return
  }

  applyTransitionStyles('beforeLeave')
}

const slideLeave = (_el: Element, done: () => void) => {
  if (!currentSlide.value.transition || isMagicMoveStep.value) {
    done()
    return
  }

  applyTransitionStyles('leave')
  done()
}

const CURSOR_IDLE_DELAY = 3000
let cursorTimer: ReturnType<typeof setTimeout> | undefined

const resetCursorVisibility = () => {
  cursorHidden.value = false
  clearTimeout(cursorTimer)
  cursorTimer = setTimeout(() => {
    cursorHidden.value = true
  }, CURSOR_IDLE_DELAY)
}

const stopCursorTracking = () => {
  clearTimeout(cursorTimer)
  document.removeEventListener('mousemove', resetCursorVisibility)
  cursorHidden.value = true
}

const handleFullScreenChange = () => {
  if (document.fullscreenElement) {
    inSlideShowMode.value = true
    requestWakeLock()
  } else {
    stopCursorTracking()
    if (inSlideShowMode.value) endSlideShow()
  }
}

const handleVisibilityChange = () => {
  if (document.visibilityState === 'visible' && inSlideShowMode.value) requestWakeLock()
}

const slideContainerStyles = computed(() => {
  return {
    clipPath: clipPath.value,
    backgroundColor: shownSlide.value?.background || '#ffffff',
    viewTransitionName: 'slideshow-slide',
  }
})

let active = false

const initFullscreenMode = async () => {
  const inFullscreen = Boolean(document.fullscreenElement) || (await requestFullscreen())
  if (!active) return exitFullscreen()
  if (!inFullscreen) {
    inSlideShowMode.value = true
    requestWakeLock()
    return
  }

  handleFullScreenChange()
}

function clickThroughMorph(event: MouseEvent) {
  if (event.target == document.documentElement) {
    changeSlideInSlideshow(slideIndex.value + 1)
  }
}

watchEffect(() => document.documentElement.style.setProperty('--slideshow-clip', clipPath.value))
document.documentElement.style.viewTransitionName = 'none'

const takeFocus = () => root.value?.focus({ preventScroll: true })

const takeFocusBack = (event: FocusEvent) => {
  if (!event.relatedTarget)
    setTimeout(() => document.activeElement === document.body && takeFocus())
}

const updateWindowSize = () => {
  windowWidth.value = window.innerWidth
  windowHeight.value = window.innerHeight
}

usePageTitle(pageTitle)
useBrowserZoomGuard()

onMounted(() => {
  active = true
  document.body.classList.add('slides-presenting')
  resetFocus()
  takeFocus()
  document.addEventListener('focusout', takeFocusBack)
  document.documentElement.addEventListener('click', clickThroughMorph)
  initFullscreenMode()
  document.addEventListener('fullscreenchange', handleFullScreenChange)
  document.addEventListener('visibilitychange', handleVisibilityChange)
  document.addEventListener('mousemove', resetCursorVisibility)
  window.addEventListener('resize', updateWindowSize)

  setTimeout(() => {
    prefetchNextSlide()
  }, 500)
})

onUnmounted(() => {
  active = false
  document.body.classList.remove('slides-presenting')
  document.removeEventListener('focusout', takeFocusBack)
  document.documentElement.removeEventListener('click', clickThroughMorph)
  document.documentElement.style.removeProperty('--slideshow-clip')
  document.documentElement.style.removeProperty('view-transition-name')
  document.removeEventListener('fullscreenchange', handleFullScreenChange)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  window.removeEventListener('resize', updateWindowSize)
  cancelAdvance()
  stopCursorTracking()
  releaseWakeLock()
  releaseVideoWarmers()

  resetSlideShowState()
  exitFullscreen()
})

watch(
  () => props.activeSlideId,
  (index, previous) => {
    const from = previous && previous - 1
    playStep(from, index - 1, () => setSlideIndex(index))
    setTimeout(() => {
      prefetchNextSlide()
    }, 200)
  },
  { immediate: true },
)

watch([shownSlide, inSlideShowMode], ([, presenting], [previous, wasPresenting]) => {
  if (presenting) scheduleAdvance(wasPresenting && Boolean(previous))
  else cancelAdvance()
})

provide('inReadonlyMode', inReadonlyMode)
provide('inSlideShowMode', inSlideShowMode)

useKeyboardShortcut([
  { combo: 'ArrowRight', description: 'Next step', group: 'Slideshow', handler: performNextStep },
  { combo: 'ArrowDown', description: 'Next step', group: 'Slideshow', handler: performNextStep },
  { combo: 'Space', description: 'Next step', group: 'Slideshow', handler: performNextStep },
  { combo: 'PageDown', description: 'Next step', group: 'Slideshow', handler: performNextStep },
  {
    combo: 'ArrowLeft',
    description: 'Previous step',
    group: 'Slideshow',
    handler: performPreviousStep,
  },
  {
    combo: 'ArrowUp',
    description: 'Previous step',
    group: 'Slideshow',
    handler: performPreviousStep,
  },
  {
    combo: 'PageUp',
    description: 'Previous step',
    group: 'Slideshow',
    handler: performPreviousStep,
  },
  {
    combo: 'Home',
    description: 'First slide',
    group: 'Slideshow',
    handler: () => changeSlideInSlideshow(0),
  },
  {
    combo: 'End',
    description: 'Last slide',
    group: 'Slideshow',
    handler: () => changeSlideInSlideshow(slides.value.length - 1),
  },
  {
    combo: 'Escape',
    description: 'End slideshow',
    group: 'Slideshow',
    handler: () => {
      if (!document.fullscreenElement) {
        endSlideShow()
      }
    },
  },
  {
    combo: 'F5',
    description: 'Restart',
    group: 'Slideshow',
    handler: () => changeSlideInSlideshow(0),
  },
])
</script>

<style>
body.slides-presenting [data-sonner-toaster] {
  display: none;
}

body.slides-presenting #app {
  visibility: hidden;
}

.slideshow-hide-cursor,
.slideshow-hide-cursor * {
  cursor: none !important;
}

::view-transition {
  clip-path: var(--slideshow-clip, none);
}

::view-transition-old(*.shape),
::view-transition-new(*.shape),
::view-transition-old(*.image),
::view-transition-new(*.image),
::view-transition-old(*.video),
::view-transition-new(*.video) {
  height: 100%;
}
</style>
