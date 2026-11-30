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
import { matchElements } from '@/apps/slides/utils/magicMove'
import { canMorphHere, playMagicMove } from '@/apps/slides/utils/magicMovePlayback'
import { getAttachmentUrl } from '@/apps/slides/utils/mediaUploads'

const inSlideShowMode = ref(false)

const onLoop = ref(false)

// Q175: a slide a co-editor deletes while it is shown stays up until the presenter moves on;
// the slide that took its place is at the shown index, so Next shows it
const heldSlide = shallowRef(null)
const shownSlide = computed(() => heldSlide.value ?? currentSlide.value)
// a slide already held is the one shown
function holdShownSlide(slide) {
  heldSlide.value ??= slide
}

// the click's user activation expires before the slideshow route finishes
// loading, so fullscreen has to be requested here and not on the other side
let pendingFullscreen = null

const requestFullscreen = () => {
  if (pendingFullscreen) return pendingFullscreen

  const el = document.documentElement
  if (!el.requestFullscreen) return Promise.resolve(false)

  // a second request would consume the already-spent activation and reject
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
    // a loop plays the whole presentation every time round
    query: { ...router.currentRoute.value.query, slide: fromStart || loop ? 1 : current },
  })
}

const resetSlideShowState = () => {
  heldSlide.value = null
  step.value = { from: null, to: null }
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

// warm-ups exist only during a slideshow: the timers behind the call sites can
// fire after it ended
const prefetchNextSlide = () => {
  if (!inSlideShowMode.value) return

  // the pairs both ways from here are worked out before the click that plays them
  for (const earlier of [slideIndex.value, slideIndex.value - 1]) {
    if (magicMoveOwnerOf({ from: earlier, to: earlier + 1 })) {
      magicMovePairs(earlier)
    }
  }

  const nextSlideIndex = slideIndex.value + 1
  if (nextSlideIndex >= slides.value.length) return
  // a warm-up must not compete with a video the audience is watching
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

// buffers the opening of the next slide's video under the url its element uses
const videoWarmers = new Map()

const warmVideo = (src, forSlideIndex) => {
  const warmer = videoWarmers.get(src)
  if (warmer) {
    // the same video on the next slide too keeps its warmer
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

// the current slide's rendered element does its own loading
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
      // Use link prefetch for images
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

// the editor's canvas behind the show has its own copies of the slide's videos
function shownVideos() {
  return [...document.querySelectorAll('[data-slideshow] video')]
}

const performPreviousStep = () => {
  const [videoEl] = shownVideos()
  if (videoEl && videoEl.currentTime > 0) {
    videoEl.currentTime = 0
    videoEl.pause()
    return
  }
  changeSlideInSlideshow(slideIndex.value - 1)
}

const performNextStep = () => {
  for (const videoEl of shownVideos()) {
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

// the step that brought the shown slide in, as slide indexes
const step = shallowRef({ from: null, to: null })

// a Magic Move between neighbours is the earlier slide's, whichever way the show goes
function magicMoveOwnerOf({ from, to }) {
  if (from == null || Math.abs(from - to) != 1) {
    return null
  }

  const owner = slides.value[Math.min(from, to)]
  const hasLater = Boolean(slides.value[Math.max(from, to)])
  return owner?.transition == 'Magic Move' && hasLater ? owner : null
}

const isMagicMoveStep = computed(() => Boolean(magicMoveOwnerOf(step.value)))

const FADE_SHARE = 0.5
const MAX_FADE_SECONDS = 1

function moveSecondsOf(owner) {
  return parseFloat(owner.transitionDuration) || 0
}

// unmatched elements fade over half the move, a second at most
function fadeSecondsOf(owner) {
  if (!owner.fadeUnmatchedElements) {
    return 0
  }

  return Math.min(moveSecondsOf(owner) * FADE_SHARE, MAX_FADE_SECONDS)
}

// one cached pairing per neighbouring two: an edit redoes only the pairs it touches
const pairsByIndex = computed(() =>
  slides.value.map((_, index) =>
    computed(() =>
      matchElements(slides.value[index]?.elements || [], slides.value[index + 1]?.elements || []),
    ),
  ),
)

function magicMovePairs(index) {
  return pairsByIndex.value[index]?.value ?? new Map()
}

// each shown element's view transition name, by id
const transitionNames = shallowRef(new Map())

// the editor's canvas shows the same element under the same id, so only the show's own counts
function videoOf(id) {
  const escaped = CSS.escape(id)
  const selector = `[data-slideshow] [data-index="${escaped}"] video`
  return document.querySelector(selector)
}

function srcsOf(...shown) {
  const elements = shown.flatMap((slide) => slide.elements)
  return new Map(elements.map((element) => [element.id, element.src]))
}

// a video that moves into the same file plays on from where it was
function resumeVideos(pairs, srcs) {
  const playing = []
  for (const [fromId, toId] of pairs) {
    const video = videoOf(fromId)
    if (video?.currentTime && srcs.get(fromId) == srcs.get(toId)) {
      playing.push({ toId, time: video.currentTime, isPaused: video.paused })
    }
  }

  return () => {
    for (const { toId, time, isPaused } of playing) {
      const video = videoOf(toId)
      if (!video) {
        continue
      }

      video.currentTime = time
      if (!isPaused) {
        video.play().catch(() => {})
      }
    }
  }
}

// the pairs run earlier to later; a step back moves the other way
function directed(pairs, isReverse) {
  if (!isReverse) {
    return pairs
  }

  return new Map(Array.from(pairs, ([earlier, later]) => [later, earlier]))
}

// each element's place in the slide's stack: by z-index, then by order on the slide
function layersOf(slide) {
  const stacked = slide.elements
    .map((element, order) => ({ id: element.id, zIndex: element.zIndex || 0, order }))
    .sort((below, above) => below.zIndex - above.zIndex || below.order - above.order)
  // from 1, so every element stays above the slide's background
  return new Map(stacked.map(({ id }, index) => [id, index + 1]))
}

function magicMoveStepOf(owner, from, to, update) {
  const earlier = Math.min(from, to)
  const earlierSlide = slides.value[earlier]
  const laterSlide = slides.value[earlier + 1]
  const pairs = magicMovePairs(earlier)
  const isReverse = to < from
  const resume = resumeVideos(directed(pairs, isReverse), srcsOf(earlierSlide, laterSlide))
  const started = step.value
  return {
    pairs,
    earlier: layersOf(earlierSlide),
    later: layersOf(laterSlide),
    isReverse,
    moveSeconds: moveSecondsOf(owner),
    fadeSeconds: fadeSecondsOf(owner),
    setNames: (names) => {
      transitionNames.value = names
    },
    update: async () => {
      // a newer step or the end of the show has taken over
      if (step.value != started) {
        return
      }

      update()
      await nextTick()
      resume()
    },
  }
}

// shows slide `to` with `update`, morphing into it when the step is a Magic Move
async function playStep(from, to, update) {
  // a loop starting over cuts back to the first slide
  const isLoop = to < from && !applyReverseTransition.value
  step.value = { from: isLoop ? null : from, to }
  const owner = magicMoveOwnerOf(step.value)
  if (!owner) {
    update()
    return
  }

  await playMagicMove(magicMoveStepOf(owner, from, to, update))
}

// the delay starts once the slide has come in: a Magic Move is the earlier
// slide's, the other transitions are the slide's own
const entranceSeconds = () => {
  const owner = magicMoveOwnerOf(step.value)
  // a Magic Move the browser cuts takes no time
  if (owner && !canMorphHere()) {
    return 0
  }

  if (owner) {
    return moveSecondsOf(owner) + fadeSecondsOf(owner)
  }

  const { transition, transitionDuration } = currentSlide.value || {}
  if (!transition || transition == 'Magic Move') return 0
  return parseFloat(transitionDuration) || 0
}

// a slide with a delay stays that long after it is done playing: a video that
// ends is watched first, a looping one is background
let advanceTimer = null

// a video that ends early still waits out the entrance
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

// a video that fails is done playing as much as one that ends; a looping one never held the slide
const restartWait = (event) => {
  if (event.target instanceof HTMLVideoElement && !event.target.loop) startWait()
}

const cancelAdvance = () => {
  clearTimeout(advanceTimer)
  document.removeEventListener('ended', restartWait, true)
  document.removeEventListener('error', restartWait, true)
}

// paused partway counts too: whoever paused it is still watching
const unfinishedVideo = () =>
  shownVideos().find(
    (video) =>
      (!video.paused || video.currentTime > 0) && !video.ended && !video.loop && !video.error,
  )

// a looping video never ends, so starting one would only hold the slide longer
const unstartedVideo = () =>
  shownVideos().find((video) => video.currentTime == 0 && video.paused && !video.loop)

const advance = () => {
  if (unfinishedVideo()) return
  const video = unstartedVideo()
  if (!video) return changeSlideInSlideshow(slideIndex.value + 1)
  // a video the timer starts is watched like the rest, then the wait starts over
  startWait()
  // one the browser refuses to play is skipped rather than waited on
  const index = slideIndex.value
  video.play().catch(() => {
    if (slideIndex.value == index) changeSlideInSlideshow(index + 1)
  })
}

// a single slide stays put, so nothing replays it on its own
const replaySlide = () => {
  for (const video of shownVideos()) {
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

    // Prefetch next slide assets after navigation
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
  isMagicMoveStep,
  playStep,
  transitionNames,
  shownSlide,
  holdShownSlide,
}
