import { computed, nextTick, ref, shallowRef } from 'vue'

import { router } from '@/apps/slides/router'
import { applyReverseTransition } from '@/apps/slides/stores/presentation'
import {
  currentSlide,
  focusedSlide,
  setSlideIndex,
  slideIndex,
  slides,
} from '@/apps/slides/stores/slide'
import { advanceSeconds } from '@/apps/slides/utils/advanceAfter'
import { getAttachmentUrl } from '@/apps/slides/utils/mediaUploads'

const inSlideShowMode = ref(false)

const onLoop = ref(false)

const heldSlide = shallowRef(null)
const shownSlide = computed(() => heldSlide.value ?? currentSlide.value)
function holdShownSlide(slide) {
  heldSlide.value ??= slide
}

let pendingFullscreen = null

const requestFullscreen = () => {
  if (pendingFullscreen) return pendingFullscreen

  const el = document.documentElement
  if (!el.requestFullscreen) return Promise.resolve(false)

  pendingFullscreen = el
    .requestFullscreen()
    .then(() => true)
    .catch(() => false)
    .finally(() => (pendingFullscreen = null))

  return pendingFullscreen
}

const exitFullscreen = () => {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
}

let wakeLock = null
let pendingWakeLock = null

const requestWakeLock = () => {
  if (pendingWakeLock) return pendingWakeLock
  if (wakeLock && !wakeLock.released) return Promise.resolve()
  if (!navigator.wakeLock) return Promise.resolve()

  pendingWakeLock = navigator.wakeLock
    .request('screen')
    .then((lock) => {
      wakeLock = lock
      if (!inSlideShowMode.value) releaseWakeLock()
    })
    .catch((error) => console.warn('Could not keep the screen awake:', error))
    .finally(() => (pendingWakeLock = null))

  return pendingWakeLock
}

const releaseWakeLock = () => {
  wakeLock?.release().catch(() => {})
  wakeLock = null
}

const startSlideShow = ({ loop = false, fromStart = false } = {}) => {
  onLoop.value = loop
  requestFullscreen()
  const current = slideIndex.value + 1
  router.replace({
    name: 'slides-slideshow',
    params: { node: router.currentRoute.value.params.node },
    query: { ...router.currentRoute.value.query, slide: fromStart || loop ? 1 : current },
  })
}

const resetSlideShowState = () => {
  heldSlide.value = null
  inSlideShowMode.value = false
  onLoop.value = false
}

const endSlideShow = () => {
  exitFullscreen()
  releaseWakeLock()
  releaseVideoWarmers()
  resetSlideShowState()
  focusedSlide.value = null
  const slide = slideIndex.value == slides.value.length ? slides.value.length : slideIndex.value + 1
  setSlideIndex(slide)
  router.replace({
    name: 'document-host',
    params: { node: router.currentRoute.value.params.node },
    query: { ...router.currentRoute.value.query, slide },
  })
}

const showSlideshowEndScreen = computed(() => {
  return !heldSlide.value && slideIndex.value >= slides.value.length
})

const prefetchedAssets = ref(new Set())

const prefetchNextSlide = () => {
  if (!inSlideShowMode.value) return
  const nextSlideIndex = slideIndex.value + 1
  if (nextSlideIndex >= slides.value.length) return
  const currentHasVideo = slides.value[slideIndex.value]?.elements?.some(
    (element) => element.type === 'video',
  )

  const nextSlide = slides.value[nextSlideIndex]
  nextSlide?.elements?.forEach((element) => {
    if (element.type === 'image' && element.src) {
      prefetchAsset(element.src, 'image')
    } else if (element.type === 'video') {
      element.poster && prefetchAsset(element.poster, 'image')
      element.src && !currentHasVideo && warmVideo(element.src, nextSlideIndex)
    }
  })
  releaseVideoWarmers(nextSlideIndex)
}

const videoWarmers = new Map()

const warmVideo = (src, forSlideIndex) => {
  const warmer = videoWarmers.get(src)
  if (warmer) {
    warmer.forSlideIndex = forSlideIndex
    return
  }
  const video = document.createElement('video')
  video.preload = 'auto'
  video.muted = true
  video.src = getAttachmentUrl(src)
  video.load()
  videoWarmers.set(src, { video, forSlideIndex })
}

const releaseVideoWarmers = (keepSlideIndex = null) => {
  for (const [src, { video, forSlideIndex }] of videoWarmers) {
    if (forSlideIndex === keepSlideIndex) continue
    video.removeAttribute('src')
    video.load()
    videoWarmers.delete(src)
  }
}

const prefetchAsset = async (src, type) => {
  if (prefetchedAssets.value.has(src)) return
  prefetchedAssets.value.add(src)

  try {
    if (type === 'image') {
      const link = document.createElement('link')
      link.rel = 'preload'
      link.href = getAttachmentUrl(src)
      link.as = 'image'
      document.head.appendChild(link)
    }
  } catch (error) {
    console.warn('Failed to prefetch asset:', src, error)
  }
}

const performPreviousStep = () => {
  const videoEl = document.querySelector('video')
  if (videoEl && videoEl.currentTime > 0) {
    videoEl.currentTime = 0
    videoEl.pause()
    return
  }
  changeSlideInSlideshow(slideIndex.value - 1)
}

const performNextStep = () => {
  const videoEls = document.querySelectorAll('video')

  for (const videoEl of videoEls) {
    if (videoEl && videoEl.currentTime == 0 && videoEl.paused) {
      videoEl.play()
      return
    }
  }
  changeSlideInSlideshow(slideIndex.value + 1)
}

const prevSlide = computed(() => {
  if (slideIndex.value == 0) return null
  return slides.value[slideIndex.value - 1]
})

const isMagicMoveApplied = computed(() => {
  if (applyReverseTransition.value) return false

  return (
    currentSlide.value?.transition == 'Magic Move' || prevSlide.value?.transition == 'Magic Move'
  )
})

const entranceSeconds = () => {
  if (isMagicMoveApplied.value) {
    const previous = prevSlide.value
    if (previous?.transition != 'Magic Move') return 0
    return (
      (parseFloat(previous.transitionDuration) || 0) + (previous.fadeUnmatchedElements ? 1.1 : 0)
    )
  }
  const { transition, transitionDuration } = currentSlide.value || {}
  if (!transition || transition == 'Magic Move') return 0
  return parseFloat(transitionDuration) || 0
}

let advanceTimer = null

let entranceEnds = 0

const scheduleAdvance = (hasEntrance = true) => {
  entranceEnds = Date.now() + (hasEntrance ? entranceSeconds() : 0) * 1000
  startWait()
}

const startWait = () => {
  cancelAdvance()
  const seconds = advanceSeconds(shownSlide.value?.advanceAfter)
  if (seconds === null) return
  const entranceLeft = Math.max(0, entranceEnds - Date.now())
  advanceTimer = setTimeout(advance, seconds * 1000 + entranceLeft)
  document.addEventListener('ended', restartWait, true)
  document.addEventListener('error', restartWait, true)
}

const restartWait = (event) => {
  if (event.target instanceof HTMLVideoElement && !event.target.loop) startWait()
}

const cancelAdvance = () => {
  clearTimeout(advanceTimer)
  document.removeEventListener('ended', restartWait, true)
  document.removeEventListener('error', restartWait, true)
}

const unfinishedVideo = () =>
  [...document.querySelectorAll('video')].find(
    (video) =>
      (!video.paused || video.currentTime > 0) && !video.ended && !video.loop && !video.error,
  )

const unstartedVideo = () =>
  [...document.querySelectorAll('video')].find(
    (video) => video.currentTime == 0 && video.paused && !video.loop,
  )

const advance = () => {
  if (unfinishedVideo()) return
  const video = unstartedVideo()
  if (!video) return changeSlideInSlideshow(slideIndex.value + 1)
  startWait()
  const index = slideIndex.value
  video.play().catch(() => {
    if (slideIndex.value == index) changeSlideInSlideshow(index + 1)
  })
}

const replaySlide = () => {
  for (const video of document.querySelectorAll('video')) {
    video.currentTime = 0
    if (video.autoplay) video.play().catch(() => {})
  }
  scheduleAdvance(false)
}

const changeSlideInSlideshow = (index) => {
  if (heldSlide.value && index > slideIndex.value) {
    index = slideIndex.value
  }

  if (index < 0) return

  heldSlide.value = null
  if (index >= slides.value.length + 1) return endSlideShow()

  applyReverseTransition.value = index < slideIndex.value

  if (onLoop.value && index >= slides.value.length) {
    index = 0
    applyReverseTransition.value = false
    if (slides.value.length == 1) return replaySlide()
  }

  nextTick(() => {
    router.replace({
      name: 'slides-slideshow',
      params: { node: router.currentRoute.value.params.node },
      query: { ...router.currentRoute.value.query, slide: index + 1 },
    })

    setTimeout(() => {
      prefetchNextSlide()
    }, 100)
  })
}

export {
  inSlideShowMode,
  showSlideshowEndScreen,
  requestFullscreen,
  exitFullscreen,
  requestWakeLock,
  releaseWakeLock,
  releaseVideoWarmers,
  startSlideShow,
  resetSlideShowState,
  endSlideShow,
  prefetchNextSlide,
  changeSlideInSlideshow,
  performNextStep,
  performPreviousStep,
  scheduleAdvance,
  cancelAdvance,
  prevSlide,
  isMagicMoveApplied,
  shownSlide,
  holdShownSlide,
}
