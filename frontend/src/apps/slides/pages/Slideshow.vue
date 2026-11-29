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

<script setup>
import { useKeyboardShortcut, usePageMeta } from 'frappe-ui'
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
import { appPageMeta, usePageTitle } from '@/platform/page-meta'

const props = defineProps({
  activeSlideId: {
    type: Number,
    required: true,
  },
})

const root = ref(null)
const transition = ref('none')
const transform = ref('')
const opacity = ref(1)
const windowWidth = ref(window.innerWidth)
const windowHeight = ref(window.innerHeight)

const clipPath = computed(() => {
  if (!inSlideShowMode.value) return 'none'
  const slideHeight = 540 * (windowWidth.value / 960)
  const inset = Math.max(0, (windowHeight.value - slideHeight) / 2)
  return `inset(${inset}px 0px ${inset}px 0px)`
})

const getElementKey = (element) => getTransitionKey(element)

// a pair shares a name across the two slides, so the browser morphs one into the other
function morphStyle(element) {
  return {
    viewTransitionName: transitionNames.value.get(element.id),
    viewTransitionClass: element.type,
  }
}

const cursorHidden = ref(true)

const slideStyles = computed(() => {
  // scale slide to fit screen width while maintaining 16:9 aspect ratio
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

const transitionMap = computed(() => {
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

const applyTransitionStyles = (hook) => {
  const styles = transitionMap.value?.[currentSlide.value.transition]?.[hook]
  if (!styles) return

  let transformVal = styles.transform
  if (transformVal && Array.isArray(transformVal)) {
    transformVal = applyReverseTransition.value ? transformVal[1] : transformVal[0]
  }

  transform.value = transformVal || transform.value
  transition.value = styles.transition || transition.value
  opacity.value = styles.opacity
}

const beforeSlideEnter = (el) => {
  if (!currentSlide.value.transition || isMagicMoveStep.value) {
    return
  }

  applyTransitionStyles('beforeEnter')
}

const slideEnter = (el, done) => {
  if (!currentSlide.value.transition || isMagicMoveStep.value) {
    done()
    return
  }

  el.offsetWidth
  applyTransitionStyles('enter')
  done()
}

const beforeSlideLeave = (el) => {
  if (!currentSlide.value.transition || isMagicMoveStep.value) {
    return
  }

  applyTransitionStyles('beforeLeave')
}

const slideLeave = (el, done) => {
  if (!currentSlide.value.transition || isMagicMoveStep.value) {
    done()
    return
  }

  applyTransitionStyles('leave')
  done()
}

const CURSOR_IDLE_DELAY = 3000
let cursorTimer = null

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

// the lock is dropped when the tab is hidden
const handleVisibilityChange = () => {
  if (document.visibilityState === 'visible' && inSlideShowMode.value) requestWakeLock()
}

const slideContainerStyles = computed(() => {
  return {
    clipPath: clipPath.value,
    backgroundColor: shownSlide.value?.background || '#ffffff',
    // the slide's background fades as its own part of the morph
    viewTransitionName: 'slideshow-slide',
  }
})

let active = false

const initFullscreenMode = async () => {
  // fullscreen is requested on the click that starts the slideshow, so the
  // change event fires before this component is around to hear it
  const inFullscreen = Boolean(document.fullscreenElement) || (await requestFullscreen())
  if (!active) return exitFullscreen()
  if (!inFullscreen) {
    // a load or a reload has no click to grant fullscreen, so the show fills the window
    inSlideShowMode.value = true
    requestWakeLock()
    return
  }

  handleFullScreenChange()
}

// a morph takes the page's clicks, which land on the root
function clickThroughMorph(event) {
  if (event.target == document.documentElement) {
    changeSlideInSlideshow(slideIndex.value + 1)
  }
}

// the morph draws above the page, so it takes the show's clip
watchEffect(() => document.documentElement.style.setProperty('--slideshow-clip', clipPath.value))
// the page stays live under the morph, so the bars outside the clip keep their black
document.documentElement.style.viewTransitionName = 'none'

const takeFocus = () => root.value?.focus({ preventScroll: true })

// a menu that started the show keeps focus until it closes, then hands it to its
// trigger, which is inert under the show, so focus falls to the page
const takeFocusBack = (event) => {
  if (!event.relatedTarget)
    setTimeout(() => document.activeElement === document.body && takeFocus())
}

const updateWindowSize = () => {
  windowWidth.value = window.innerWidth
  windowHeight.value = window.innerHeight
}

// the title goes through the platform's page meta
usePageTitle(pageTitle)
usePageMeta(() => ({ icon: appPageMeta(pageTitle(), 'Slides').icon }))
useBrowserZoomGuard()

onMounted(() => {
  active = true
  document.body.classList.add('slides-presenting')
  resetFocus()
  // keys go to the show, not to whatever started it underneath
  takeFocus()
  document.addEventListener('focusout', takeFocusBack)
  document.documentElement.addEventListener('click', clickThroughMorph)
  initFullscreenMode()
  document.addEventListener('fullscreenchange', handleFullScreenChange)
  document.addEventListener('visibilitychange', handleVisibilityChange)
  document.addEventListener('mousemove', resetCursorVisibility)
  window.addEventListener('resize', updateWindowSize)

  // Initial prefetch of next slide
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

  // leaving by any route other than endSlideShow would strand the editor in fullscreen
  resetSlideShowState()
  exitFullscreen()
})

watch(
  () => props.activeSlideId,
  (index, previous) => {
    const from = previous && previous - 1
    playStep(from, index - 1, () => setSlideIndex(index))
    // Prefetch next slide when current slide changes
    setTimeout(() => {
      prefetchNextSlide()
    }, 200)
  },
  { immediate: true },
)

// any change of slide, by hand, by the timer, or by the load, restarts the wait
// the slide the show opens on, or loads into, waits only its delay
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
    // in fullscreen, Esc leaves it and the change ends the show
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

/* the show covers the page, and a page still drawn under it slows the morph */
body.slides-presenting #app {
  visibility: hidden;
}

/* has to beat the cursor elements set on themselves */
.slideshow-hide-cursor,
.slideshow-hide-cursor * {
  cursor: none !important;
}

/* the morph stays inside the slide, as the show clips it */
::view-transition {
  clip-path: var(--slideshow-clip, none);
}

/* a frame that changes shape stretches its picture with it; text keeps its proportions */
::view-transition-old(*.shape),
::view-transition-new(*.shape),
::view-transition-old(*.image),
::view-transition-new(*.image),
::view-transition-old(*.video),
::view-transition-new(*.video) {
  height: 100%;
}
</style>
