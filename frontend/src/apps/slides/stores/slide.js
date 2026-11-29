import { toast } from 'frappe-ui'
import { computed, reactive, ref } from 'vue'

import { api, client } from '@/api'
import { router } from '@/apps/slides/router'
import { flushPendingBlur, resetFocus } from '@/apps/slides/stores/element'
import { commandHistory } from '@/apps/slides/stores/historyMeta'
import { isLive } from '@/apps/slides/stores/liveDeck'
import {
  contextFor,
  currentOpening,
  inReadonlyMode,
  presentationId,
  presentationTheme,
  slidesLength,
  templateList,
  transformElements,
} from '@/apps/slides/stores/presentation'
import { remapElementIds } from '@/apps/slides/utils/connectors'
import { cloneObj } from '@/apps/slides/utils/helpers'
import { keepOrigins } from '@/apps/slides/utils/magicMove'
import { randomId } from '@/platform/random-id'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

import { addSlideCommand, editSlideCommand, removeSlideCommand } from './commands'
import { inSlideShowMode } from './slideshow'
import { drawTemplateLayouts } from './templateLayouts'

/** @type {import('vue').Ref<Record<string, unknown>[]>} */
const slides = ref([])

/** @type {import('vue').Ref<number>} */
const slideIndex = ref()
const focusedSlide = ref(null)

const currentSlide = computed(() => slides.value[slideIndex.value])

const selectionBounds = reactive({
  left: 0,
  top: 0,
  width: 0,
  height: 0,
})

/** @type {{ left?: number, top?: number, width?: number, height?: number, scale?: number }} */
const slideBounds = reactive({})

// an element measures zero in one axis while its text editor is swapped out, and
// a selection box never legitimately collapses, so keep the last known size
const updateSelectionBounds = (newBounds) => {
  if (newBounds.width === 0 || newBounds.height === 0) return
  Object.assign(selectionBounds, newBounds)
}

const guideVisibilityMap = reactive({
  centerX: false,
  centerY: false,
  leftEdge: false,
  rightEdge: false,
  topEdge: false,
  bottomEdge: false,
})

const insertSlide = async (newSlide, index) => {
  commandHistory.execute(
    addSlideCommand({
      slide: newSlide,
      index: index + 1,
      slideIndex: slideIndex.value,
    }),
  )
}

const getNewSlide = (toDuplicate = false, layoutObject, source = currentSlide.value) => {
  let layout = null

  if (toDuplicate) {
    layout = { ...source }
  } else {
    layout = layoutObject || null
    layout.elements =
      typeof layout?.elements === 'string' ? JSON.parse(layout.elements) : layout?.elements || []
  }

  let slide = {}
  if (layout) {
    slide = { ...layout }
    // the same layout is inserted more than once, so its stored ids can't carry over
    const copies = layout.elements.map(cloneObj)
    if (toDuplicate) {
      keepOrigins(copies)
    }

    slide.elements = remapElementIds(copies)
  }

  // override metadata and generate unique IDs for elements
  slide.clientId = randomId()
  slide.parent = presentationId.value
  if (!toDuplicate) {
    slide.fadeUnmatchedElements = 1
    slide.transitionDuration = 0
    slide.transition = 'None'
  }

  return slide
}

const setSlideIndex = (index) => {
  index = parseInt(index) - 1
  if (!inSlideShowMode.value) index = Math.min(index, slidesLength.value - 1)
  slideIndex.value = index
}

const changeSlide = (index, focus = true) => {
  index = Math.max(0, Math.min(index, slidesLength.value - 1))

  slideIndex.value = index

  if (focus) {
    focusedSlide.value = index
  } else {
    focusedSlide.value = null
  }

  // the query only mirrors the slide we already landed on, so nothing waits on it
  router.replace({
    query: { slide: index + 1 },
  })
}

const deleteSlide = (deleteActive, index) => {
  let deleteIndex = index ?? focusedSlide.value
  if (deleteIndex == null && deleteActive) deleteIndex = slideIndex.value
  if (deleteIndex == null) return

  flushPendingBlur()
  resetFocus()

  // if there is only one slide, reset the slide state instead of deleting
  const totalLength = slides.value.length

  if (totalLength == 1) {
    // clearing the only slide's contents must go through history so it stays undoable
    const slide = slides.value[0]
    if (slide.elements.length)
      commandHistory.execute(
        editSlideCommand({
          slideId: slide.clientId,
          property: 'elements',
          oldValue: cloneObj(slide.elements),
          newValue: [],
        }),
      )
    focusedSlide.value = null
    return
  }

  commandHistory.execute(
    removeSlideCommand({
      slide: slides.value[deleteIndex],
      index: deleteIndex,
      slideIndex: slideIndex.value,
    }),
  )
}

const changeEditorSlide = (index, focus = true) => {
  if (!inReadonlyMode.value) {
    flushPendingBlur()
    resetFocus()
  }
  return changeSlide(index, focus)
}

// a layout's pictures belong to its template: the slide takes this presentation's own
const adoptLayoutMedia = async (slide) => {
  if (isLive() && !navigator.onLine) {
    toast.error(__('Go online to add this slide'))
    return null
  }

  const id = presentationId.value
  try {
    const adopted = await client.mutation(
      api.slides.media.adoptSlide,
      { parent: id, slide },
      { context: contextFor(id) },
    )
    return typeof adopted.elements === 'string' ? JSON.parse(adopted.elements) : adopted.elements
  } catch (error) {
    toast.error(
      (error instanceof TransportError && error.type !== 'NetworkError' && error.message) ||
        __('Could not add the slide'),
    )
    return null
  }
}

const insertDuplicateSlide = async (index, layoutObj, toDuplicate) => {
  if (index == null) index = slideIndex.value

  const source = slides.value[index]
  const newSlide = getNewSlide(toDuplicate, layoutObj, source)

  if (!toDuplicate) {
    const stillOpen = currentOpening()
    if (newSlide.elements.some((element) => element.src || element.poster)) {
      const adopted = await adoptLayoutMedia(newSlide)
      if (!adopted || !stillOpen()) {
        return
      }
      newSlide.elements = adopted
    }
    newSlide.elements = await transformElements(newSlide.elements)
    if (!stillOpen()) {
      return
    }
  }

  insertSlide(newSlide, index)
}

const duplicateSlide = (index = slideIndex.value) => {
  insertDuplicateSlide(index, null, true)
}

const addEmptySlide = async (event, index) => {
  event?.preventDefault()
  const theme = presentationTheme.value
  const stillOpen = currentOpening()
  await drawTemplateLayouts([theme])
  const layout = templateList.value.find((template) => template.name === theme)?.layouts[0]
  if (layout && stillOpen()) {
    handleInsertSlide(index, cloneObj(layout))
  }
}

const handleInsertSlide = (index, layoutObj) => {
  // TODO: support replacing the current slide (must route through command history)
  insertDuplicateSlide(index, layoutObj)
}

export {
  slideIndex,
  slides,
  currentSlide,
  slideBounds,
  selectionBounds,
  guideVisibilityMap,
  focusedSlide,
  updateSelectionBounds,
  insertSlide,
  getNewSlide,
  setSlideIndex,
  changeSlide,
  deleteSlide,
  changeEditorSlide,
  duplicateSlide,
  addEmptySlide,
  handleInsertSlide,
}
