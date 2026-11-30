import { generateHTML } from '@tiptap/core'
import { toast } from 'frappe-ui'
import { computed, nextTick, ref, watch } from 'vue'

import { resetGrowthBaseline, useTextEditor } from '@/apps/slides/composables/useTextEditor'
import {
  addElementCommand,
  batchCommand,
  editElementCommand,
  removeElementCommand,
} from '@/apps/slides/stores/commands'
import { interactionOffset, markTurnedFixed } from '@/apps/slides/stores/interaction'
import {
  extensions,
  hasTableNode,
  patchEmptyParagraphs,
  ZWSP,
} from '@/apps/slides/stores/tiptapSetup'
import { translate as __ } from '@/platform/translation'

import { guessShapeColorsFromBackground, guessTextColorFromBackground } from '../utils/color'
import { getBoundTargetIds, getLineBox, remapElementIds } from '../utils/connectors'
import { getBorderInset, getCoverCrop, isFullRect } from '../utils/cropGeometry'
import { cloneObj, generateUniqueId } from '../utils/helpers'
import { fileUploadHandler, getAttachmentUrl, MEDIA_UPLOAD_ENDPOINT } from '../utils/mediaUploads'
import { getMinSizeForElement } from '../utils/resize'
import { shareTableWidth } from '../utils/tableWidths'
import { getElementDiv } from './elementRegistry'
import { commandHistory } from './historyMeta'
import { askLivePush, currentId, isLive, isTextEditedHere, wasLastTextChangeHere } from './liveDeck'
import { presentationId } from './presentation'
import {
  currentSlide,
  selectionBounds,
  slideBounds,
  slideIndex,
  slides,
  updateSelectionBounds,
} from './slide'
import {
  getCommandsToInitElementRefId,
  getCommandsToUpdateElementRefId,
  getTransitionKey,
} from './transition'

const findSlideElement = (id) => currentSlide.value?.elements.find((el) => el.id === id)

/** @type {import('vue').Ref<string[]>} */
const activeElementIds = ref([])
/** @type {import('vue').Ref<string | null>} */
const focusElementId = ref(null)
const pairElementId = ref(null)
const pendingShapeType = ref(null)
const pendingShapePreset = ref({})

const dragOccurred = ref(false)

const activeElements = computed(() => {
  let elements = []
  currentSlide.value?.elements.forEach((element) => {
    if (activeElementIds.value.includes(element.id)) {
      elements.push(element)
    }
  })
  return elements
})

const isSelectionLocked = computed(
  () => activeElements.value.length > 0 && activeElements.value.every((el) => el.locked),
)

const hasLockedElements = computed(
  () => currentSlide.value?.elements.some((el) => el.locked) ?? false,
)

const hasUnlockedElements = computed(
  () => currentSlide.value?.elements.some((el) => !el.locked) ?? false,
)

const activeElement = computed(() => {
  if (focusElementId.value) {
    return currentSlide.value?.elements.find((element) => element.id === focusElementId.value)
  } else if (activeElementIds.value.length == 1) {
    return activeElements.value[0]
  }
  return undefined
})

const isMultiSelection = computed(() => activeElementIds.value.length > 1)

const hasTextContent = (element) => ['text', 'table'].includes(element?.type)

const firstEditableElement = computed(() => {
  if (activeElement.value) return activeElement.value
  const selected = activeElementIds.value.map(findSlideElement)
  return selected.find((el) => el && !el.locked) ?? selected[0]
})

const isTextSelection = computed(
  () => isMultiSelection.value && activeElements.value.every(hasTextContent),
)

function setActiveElements(given) {
  const ids = given.map(currentId)
  if (ids.length == 1 && activeElementIds.value.includes(ids[0])) return
  activeElementIds.value = ids
  focusElementId.value = null
}

const setLocked = (elementIds, locked) => {
  const idsToSet = elementIds.filter((id) => {
    const element = findSlideElement(id)
    return element && !!element.locked !== locked
  })
  if (!idsToSet.length) return

  commandHistory.execute(
    editElementCommand({
      slideId: currentSlide.value.clientId,
      elementIds: idsToSet,
      property: 'locked',
      oldValue: locked ? undefined : true,
      newValue: locked ? true : undefined,
    }),
  )
}

const toggleLock = async () => {
  const ids = [...activeElementIds.value]
  if (!ids.length) return

  const locking = !isSelectionLocked.value
  if (locking && focusElementId.value) {
    exitTextEditing()
    await nextTick()
  }

  setLocked(ids, locking)
}

const lockAll = () =>
  setLocked(
    (currentSlide.value?.elements || []).map((el) => el.id),
    true,
  )

const unlockAll = () =>
  setLocked(
    (currentSlide.value?.elements || []).map((el) => el.id),
    false,
  )

const getElementContent = (element) => {
  const contentJSON = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        attrs: {
          textAlign: element.textAlign || 'center',
          lineHeight: element.lineHeight || 1.5,
        },
        content: [
          {
            type: 'text',
            text: element.innerText || 'Text',
            marks: [
              {
                type: 'textStyle',
                attrs: {
                  fontSize: element.fontSize,
                  fontFamily: element.fontFamily,
                  color: element.color,
                  letterSpacing: element.letterSpacing,
                  opacity: 100,
                },
              },
            ],
          },
        ],
      },
    ],
  }

  return generateHTML(contentJSON, extensions)
}

const getEmptyTableCells = (rows, cols) =>
  Array.from({ length: rows }, (_, row) =>
    Array.from({ length: cols }, () => ({ lines: [], colspan: 1, rowspan: 1, header: row === 0 })),
  )

const getInitialTableContent = (cells, columnWidths, cellStyles) => {
  const getTextColor = ({ color, fill }) =>
    color || (fill ? guessTextColorFromBackground(fill) : cellStyles.color)

  const getFontSize = ({ size = 1 }) =>
    Math.min(800, Math.max(5, Math.round(cellStyles.fontSize * size)))

  const getMarks = (style) => [
    {
      type: 'textStyle',
      attrs: { ...cellStyles, color: getTextColor(style), fontSize: getFontSize(style) },
    },
    ...['bold', 'italic', 'underline', 'strike'].flatMap((mark) =>
      style[mark] ? [{ type: mark }] : [],
    ),
  ]

  const getParagraph = (line, style) => ({
    type: 'paragraph',
    attrs: { textAlign: style.align || 'left', lineHeight: 1.5 },
    content: [
      {
        type: 'text',
        text: line || ZWSP,
        marks: getMarks(style),
      },
    ],
  })

  const getCell = (col, { lines, colspan, rowspan, style = {}, header }) => ({
    type: header ? 'tableHeader' : 'tableCell',
    attrs: {
      colspan,
      rowspan,
      colwidth: columnWidths.slice(col, col + colspan),
      backgroundColor: style.fill,
    },
    content: (lines.length ? lines : ['']).map((line) => getParagraph(line, style)),
  })

  const getRow = (rowCells) => ({
    type: 'tableRow',
    content: rowCells.flatMap((cell, col) => (cell ? [getCell(col, cell)] : [])),
  })

  const contentJSON = {
    type: 'doc',
    content: [{ type: 'table', content: cells.map(getRow) }],
  }

  return generateHTML(contentJSON, extensions)
}

const getInitialShapeTextContent = (shapeElement) => {
  return getElementContent({
    textAlign: 'center',
    lineHeight: 1.5,
    fontSize: 20,
    fontFamily: 'Inter',
    color: guessTextColorFromBackground(shapeElement.fillColor || '#ffffff'),
    letterSpacing: 0,
    innerText: '​',
  })
}

const lastMarkers = {
  line: { markerStart: 'none', markerEnd: 'none' },
  connector: { markerStart: 'none', markerEnd: 'arrow' },
}

const rememberMarkers = (element) => {
  const tool = element.connector ? 'connector' : 'line'
  lastMarkers[tool] = { markerStart: element.markerStart, markerEnd: element.markerEnd }
}

const getShapeDefaults = (shapeType) => {
  let width, height, strokeColor, strokeWidth, borderRadius, elementShapeType
  const { markerStart, markerEnd } = lastMarkers[shapeType] ?? lastMarkers.line

  const { fillColor, strokeColor: defaultStrokeColor } = guessShapeColorsFromBackground(
    currentSlide.value?.background,
  )

  switch (shapeType) {
    case 'rectangle':
      width = 300
      height = 200
      strokeColor = defaultStrokeColor
      strokeWidth = 2
      borderRadius = 0
      elementShapeType = 'rectangle'
      break
    case 'oval':
    case 'circle':
      width = 300
      height = 200
      strokeColor = defaultStrokeColor
      strokeWidth = 2
      borderRadius = 0
      elementShapeType = 'oval'
      break
    case 'diamond':
    case 'triangle':
    case 'pentagon':
      width = 300
      height = 300
      strokeColor = defaultStrokeColor
      strokeWidth = 2
      borderRadius = 0
      elementShapeType = shapeType
      break
    case 'line':
    case 'connector':
      width = 300
      height = 1
      strokeColor = defaultStrokeColor
      strokeWidth = 1
      borderRadius = 0
      elementShapeType = 'line'
      break
  }

  return {
    width,
    height,
    strokeColor,
    strokeWidth,
    borderRadius,
    fillColor,
    elementShapeType,
    markerStart,
    markerEnd,
  }
}

const addShapeElement = async (shapeType, bounds = null, overrides = {}) => {
  if (!shapeType) return

  const {
    width: defaultWidth,
    height: defaultHeight,
    fillColor,
    strokeColor,
    strokeWidth,
    borderRadius,
    elementShapeType,
    markerStart,
    markerEnd,
  } = getShapeDefaults(shapeType)

  if (!elementShapeType) return

  const slideWidth = slideBounds.width / slideBounds.scale
  const slideHeight = slideBounds.height / slideBounds.scale

  if (elementShapeType === 'line' && bounds?.x1 !== undefined) {
    const { x1, y1, x2, y2 } = bounds
    bounds = getLineBox({ x: x1, y: y1 }, { x: x2, y: y2 }, strokeWidth)
  }

  const width = bounds?.width ?? defaultWidth
  const height = elementShapeType === 'line' ? strokeWidth : (bounds?.height ?? defaultHeight)
  const left = bounds?.left ?? (slideWidth - width) / 2
  const top = bounds?.top ?? (slideHeight - height) / 2

  const element = {
    id: generateUniqueId(),
    zIndex: currentSlide.value.elements.length + 1,
    width,
    height,
    left,
    top,
    opacity: 100,
    rotation: bounds?.rotation ?? 0,
    type: 'shape',
    shapeType: elementShapeType,
    fillColor,
    strokeColor,
    strokeWidth,
    borderRadius,
    markerStart,
    markerEnd,
    strokeStyle: 'solid',
    shadowColor: '#7C7C7CFF',
    shadowOpacity: 100,
    shadowBlur: 0,
    shadowOffset: 0,
    shadowAngle: 45,
    ...overrides,
  }

  const refCommands = getCommandsToUpdateElementRefId(element) || []

  const commands = [
    addElementCommand({
      slideId: currentSlide.value.clientId,
      element: element,
    }),
    ...refCommands,
  ]

  commandHistory.execute(
    batchCommand({
      slideId: currentSlide.value.clientId,
      elementIds: [element.id],
      commands,
    }),
  )
}

const createMeasuringDiv = (html) => {
  const tempTextElement = document.createElement('div')

  tempTextElement.className = 'textElement text-auto-width'
  Object.assign(tempTextElement.style, {
    position: 'absolute',
    visibility: 'hidden',
  })
  tempTextElement.innerHTML = html

  return tempTextElement
}

const measureHTMLList = (htmls) => {
  const divs = htmls.map(createMeasuringDiv)
  divs.forEach((div) => document.body.appendChild(div))

  const sizes = divs.map((div) => {
    const { width: elementWidth, height: elementHeight } = div.getBoundingClientRect()
    return { elementWidth, elementHeight }
  })

  divs.forEach((div) => document.body.removeChild(div))

  return sizes
}

const measureHTML = (html) => measureHTMLList([html])[0]

const getTextElementDimensions = (presets) => measureHTML(getElementContent(presets))

const addTextElement = async (text, position, contentHTML = null) => {
  const elementPresets = {
    textAlign: 'center',
    fontSize: 28,
    fontFamily: 'Inter',
    color: guessTextColorFromBackground(currentSlide.value.background),
    innerText: text,
    letterSpacing: 0,
    lineHeight: 1.5,
  }

  if (!position) {
    const { elementWidth, elementHeight } = contentHTML
      ? measureHTML(contentHTML)
      : getTextElementDimensions(elementPresets)
    position = getLeftTopForCenteredElement(elementWidth, elementHeight)
  }

  const element = {
    id: generateUniqueId(),
    zIndex: currentSlide.value.elements.length + 1,
    transformOrigin: 'top left',
    transform: 'none',
    left: position.left,
    top: position.top,
    type: 'text',
    content: contentHTML ?? getElementContent(elementPresets),
    lineHeight: elementPresets.lineHeight,
  }

  const refCommands = getCommandsToUpdateElementRefId(element) || []

  const commands = [
    addElementCommand({
      slideId: currentSlide.value.clientId,
      element: element,
    }),
    ...refCommands,
  ]

  commandHistory.execute(
    batchCommand({
      slideId: currentSlide.value.clientId,
      elementIds: [element.id],
      focusElementId: element.id,
      commands,
    }),
  )
}

const addTableElement = async (cells, columnRatios) => {
  const rows = cells.length
  const cols = cells[0].length

  const slideWidth = slideBounds.width / slideBounds.scale
  const columnWidths = shareTableWidth(
    cols * Math.min(150, Math.floor(slideWidth / cols)),
    columnRatios || Array(cols).fill(1),
  )
  const width = columnWidths.reduce((total, columnWidth) => total + columnWidth, 0)

  const position = getLeftTopForCenteredElement(width, rows * 40)

  const cellStyles = {
    fontSize: 18,
    fontFamily: 'Inter',
    color: guessTextColorFromBackground(currentSlide.value.background),
    letterSpacing: 0,
    opacity: 100,
  }

  const element = {
    id: generateUniqueId(),
    zIndex: currentSlide.value.elements.length + 1,
    left: position.left,
    top: Math.max(0, position.top),
    width,
    opacity: 100,
    type: 'table',
    color: cellStyles.color,
    content: getInitialTableContent(cells, columnWidths, cellStyles),
  }

  const refCommands = getCommandsToUpdateElementRefId(element) || []

  const commands = [
    addElementCommand({
      slideId: currentSlide.value.clientId,
      element: element,
    }),
    ...refCommands,
  ]

  commandHistory.execute(
    batchCommand({
      slideId: currentSlide.value.clientId,
      elementIds: [element.id],
      commands,
    }),
  )
}

const savePoster = async (posterDataUrl) => {
  try {
    const blob = await (await fetch(posterDataUrl)).blob()
    const extension = blob.type.split('/')[1] || 'webp'
    const file = new File([blob], `poster-${generateUniqueId()}.${extension}`, { type: blob.type })
    const fileDoc = await fileUploadHandler.upload(file, {
      doctype: 'Presentation',
      docname: presentationId.value,
      private: true,
      upload_endpoint: MEDIA_UPLOAD_ENDPOINT,
    })
    return fileDoc.file_url
  } catch (error) {
    console.error(__('Could not save poster'), error)
    return null
  }
}

const POSTER_MAX_EDGE = 1920
const POSTER_QUALITY = 0.8

const captureMediaFrame = (media, width, height) => {
  const scale = Math.min(1, POSTER_MAX_EDGE / Math.max(width, height))

  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)

  const context = canvas.getContext('2d')
  context.drawImage(media, 0, 0, canvas.width, canvas.height)

  return canvas.toDataURL('image/webp', POSTER_QUALITY)
}

const isGifFile = (file) => {
  return (
    file.file_type?.toLowerCase() === 'gif' ||
    file.file_name?.toLowerCase().endsWith('.gif') ||
    file.file_url?.toLowerCase().endsWith('.gif')
  )
}

const generateImagePoster = async (imageUrl) => {
  const img = new Image()
  img.src = imageUrl
  await img.decode()

  return await savePoster(captureMediaFrame(img, img.naturalWidth, img.naturalHeight))
}

const getVideoElementClone = (videoUrl) => {
  const videoElement = document.createElement('video')

  videoElement.crossOrigin = 'anonymous'
  videoElement.preload = 'auto'
  videoElement.muted = true
  videoElement.src = videoUrl
  videoElement.style.position = 'absolute'
  videoElement.style.left = '-9999px'
  videoElement.style.width = '400px'
  videoElement.style.height = 'auto'

  return videoElement
}

const handleVideoCloneDataLoad = (videoClone, resolve, reject) => {
  try {
    resolve({
      frame: captureMediaFrame(videoClone, videoClone.videoWidth, videoClone.videoHeight),
      aspectRatio: videoClone.videoWidth / videoClone.videoHeight,
    })
  } catch (err) {
    reject(err)
  } finally {
    videoClone.remove()
  }
}

const getProbeUrl = (src, localFile) =>
  localFile ? URL.createObjectURL(localFile) : getAttachmentUrl(src)

const revokeProbeUrl = (url) => {
  if (url.startsWith('blob:')) URL.revokeObjectURL(url)
}

const captureVideoFrame = async (videoUrl) => {
  return new Promise((resolve, reject) => {
    const videoClone = getVideoElementClone(videoUrl)
    document.body.appendChild(videoClone)

    videoClone.addEventListener('loadeddata', () => (videoClone.currentTime = 0.05), {
      once: true,
    })

    videoClone.addEventListener(
      'seeked',
      () => handleVideoCloneDataLoad(videoClone, resolve, reject),
      { once: true },
    )

    videoClone.addEventListener(
      'error',
      () => {
        videoClone.remove()
        reject(new Error('Failed to load video for frame capture'))
      },
      { once: true },
    )
  })
}

const getNaturalAspectRatio = (src) => {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img.naturalWidth / img.naturalHeight)
    img.onerror = reject
    img.src = src
  })
}

const getNaturalSize = async (dataURL) => {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () =>
      resolve({
        width: (img.naturalWidth / 2) * (900 / 960),
        aspectRatio: img.naturalWidth / img.naturalHeight,
      })
    img.onerror = reject
    img.src = dataURL
  })
}

const getLeftTopForCenteredElement = (elementWidth, elementHeight) => {
  const slideWidth = slideBounds.width / slideBounds.scale
  const slideHeight = slideBounds.height / slideBounds.scale

  const elementLeft = (slideWidth - elementWidth) / 2
  const elementTop = (slideHeight - elementHeight) / 2

  return { left: elementLeft, top: elementTop }
}

const addMediaElement = async (file, type, targetSlide, localFile) => {
  const src = file.file_url

  let elementWidth = 0
  let elementHeight = 0

  let position = {
    left: 0,
    top: 0,
  }

  let videoPoster = null
  let imagePoster = null

  if (type == 'image') {
    const imageUrl = getProbeUrl(src, localFile)
    try {
      const { width, aspectRatio } = await getNaturalSize(imageUrl)
      elementWidth = Math.max(Math.min(width, 800), 30)
      elementHeight = elementWidth / aspectRatio
      position = getLeftTopForCenteredElement(elementWidth, elementHeight)
      if (isGifFile(file)) imagePoster = await generateImagePoster(imageUrl)
    } finally {
      revokeProbeUrl(imageUrl)
    }
  } else {
    elementWidth = 400
    const videoUrl = getProbeUrl(src, localFile)
    try {
      const { frame, aspectRatio } = await captureVideoFrame(videoUrl)
      elementHeight = elementWidth / aspectRatio
      videoPoster = await savePoster(frame)
    } catch {
      elementHeight = elementWidth * (9 / 16)
    } finally {
      revokeProbeUrl(videoUrl)
    }
    position = getLeftTopForCenteredElement(elementWidth, elementHeight)
  }

  if (isLive() && !slides.value.includes(targetSlide)) {
    targetSlide = currentSlide.value
    toast.info(__('Its slide was deleted, so it was added here'))
  }

  const slideIdx = slides.value.indexOf(targetSlide)
  if (slideIdx === -1) return

  let element = {
    id: generateUniqueId(),
    zIndex: targetSlide.elements.length + 1,
    width: elementWidth,
    height: elementHeight,
    left: position.left,
    top: position.top,
    opacity: 100,
    type: type,
    src: src,
    attachmentName: file.name,
    borderStyle: 'none',
    borderWidth: 0,
    borderRadius: 0,
    borderColor: '#d2d2d2ff',
    shadowColor: '#7C7C7CFF',
    shadowOpacity: 100,
    shadowBlur: 0,
    shadowOffset: 0,
    shadowAngle: 45,
  }
  if (type == 'video') {
    element.poster = videoPoster
    element.autoplay = false
    element.loop = false
    element.playbackRate = 1
  } else {
    element.invertX = 1
    element.invertY = 1
    if (imagePoster) {
      element.poster = imagePoster
    }
  }

  const refCommands = getCommandsToUpdateElementRefId(element, slideIdx) || []

  const commands = [
    addElementCommand({
      slideId: targetSlide.clientId,
      element: element,
    }),
    ...refCommands,
  ]

  commandHistory.execute(
    batchCommand({
      slideId: targetSlide.clientId,
      elementIds: [element.id],
      commands,
      skipJumpOnExecute: targetSlide !== currentSlide.value,
    }),
  )
}

const probeReplacementMedia = async (element, fileDoc, localFile) => {
  if (element.type === 'video') {
    const videoUrl = getProbeUrl(fileDoc.file_url, localFile)
    try {
      const { frame, aspectRatio } = await captureVideoFrame(videoUrl)
      return { poster: await savePoster(frame), aspect: aspectRatio }
    } catch {
      return { poster: null }
    } finally {
      revokeProbeUrl(videoUrl)
    }
  }

  const imageUrl = getProbeUrl(fileDoc.file_url, localFile)
  try {
    return {
      newAspect: await getNaturalAspectRatio(imageUrl),
      poster: isGifFile(fileDoc) ? await generateImagePoster(imageUrl) : null,
    }
  } finally {
    revokeProbeUrl(imageUrl)
  }
}

const pushVideoReplaceEdits = (element, { frameHeight, poster, aspect }, pushEdit) => {
  if (element.poster !== poster) pushEdit('poster', element.poster, poster)

  if (frameHeight && Number.isFinite(aspect) && aspect > 0) {
    const inset = getBorderInset(element)
    const newHeight = (element.width - 2 * inset) / aspect + 2 * inset
    if (newHeight !== element.height) pushEdit('height', element.height, newHeight)
  }
}

const pushImageReplaceEdits = (element, { frameHeight, newAspect, poster }, pushEdit) => {
  if (!element.height && frameHeight) pushEdit('height', element.height, frameHeight)

  const inset = getBorderInset(element)

  const frameAspect = (element.width - 2 * inset) / (frameHeight - 2 * inset)
  const coverCrop = getCoverCrop(newAspect, frameAspect)
  const newCrop = isFullRect(coverCrop) ? undefined : coverCrop
  if (element.crop || newCrop) pushEdit('crop', element.crop, newCrop)

  const newPoster = poster ?? undefined
  if ((element.poster ?? undefined) !== newPoster) pushEdit('poster', element.poster, newPoster)
}

const replaceMediaElement = async (element, fileDoc, localFile) => {
  const frameHeight = element.height || getElementDiv(element.id)?.offsetHeight

  const srcChanged = element.src !== fileDoc.file_url
  const probes = srcChanged ? await probeReplacementMedia(element, fileDoc, localFile) : null

  const slideIdx = slides.value.findIndex((s) => s.elements.includes(element))
  if (slideIdx === -1) return
  const slideId = slides.value[slideIdx].clientId

  let commands = []
  const pushEdit = (property, oldValue, newValue) => {
    commands.push(
      editElementCommand({ slideId, elementIds: [element.id], property, oldValue, newValue }),
    )
  }

  if (srcChanged) {
    pushEdit('src', element.src, fileDoc.file_url)
    if (element.type === 'video')
      pushVideoReplaceEdits(element, { frameHeight, ...probes }, pushEdit)
    if (element.type === 'image')
      pushImageReplaceEdits(element, { frameHeight, ...probes }, pushEdit)
  }

  if (element.attachmentName !== fileDoc.name) {
    pushEdit('attachmentName', element.attachmentName, fileDoc.name)
  }

  commands = commands.concat(getCommandsToUpdateElementRefId(element, slideIdx) || [])

  if (commands.length) {
    commandHistory.execute(
      batchCommand({
        slideId,
        elementIds: [element.id],
        commands,
        skipJumpOnExecute: true,
      }),
    )
  }
}

const duplicateElements = async (e, elements, srcSlide, toDisplace = true) => {
  e?.preventDefault()

  if (!elements?.length) return

  if (srcSlide == null) srcSlide = slideIndex.value

  const displaceByPx = srcSlide == slideIndex.value && toDisplace ? 40 : 0

  let commands = []
  let newSelection = []

  const baseZIndex = currentSlide.value.elements.length
  const slideKeys = new Set(currentSlide.value.elements.map(getTransitionKey))
  const sortedElements = [...elements].sort((a, b) => (a.zIndex || 1) - (b.zIndex || 1))
  const copies = remapElementIds(
    sortedElements.map((element) => JSON.parse(JSON.stringify(element))),
  )

  sortedElements.forEach((element, index) => {
    const newElement = copies[index]
    delete newElement.locked
    if (slideKeys.has(newElement.refId)) {
      delete newElement.refId
    }

    slideKeys.add(getTransitionKey(newElement))

    newElement.zIndex = baseZIndex + index + 1
    newElement.top += displaceByPx
    newElement.left += displaceByPx

    commands.push(
      addElementCommand({
        slideId: currentSlide.value.clientId,
        element: newElement,
      }),
    )

    commands = commands.concat(getCommandsToInitElementRefId(newElement, element, srcSlide))

    newSelection.push(newElement.id)
  })

  commandHistory.execute(
    batchCommand({
      slideId: currentSlide.value.clientId,
      elementIds: newSelection,
      commands,
    }),
  )
}

const getDetachCommands = (idsToDelete) => {
  const commands = []
  const orphaned = []
  currentSlide.value.elements.forEach((element) => {
    if (idsToDelete.includes(element.id)) return
    const boundIds = getBoundTargetIds(element.connector)
    if (!boundIds.some((id) => idsToDelete.includes(id))) return
    const bothDeleted =
      element.connector.start &&
      element.connector.end &&
      boundIds.every((id) => idsToDelete.includes(id))
    if (bothDeleted && !element.locked) return orphaned.push(element.id)
    const connector = { ...element.connector }
    ;['start', 'end'].forEach((end) => {
      if (idsToDelete.includes(connector[end]?.elementId)) connector[end] = null
    })
    commands.push(
      editElementCommand({
        slideId: currentSlide.value.clientId,
        elementIds: [element.id],
        property: 'connector',
        oldValue: element.connector,
        newValue: connector,
        bypassLock: true,
      }),
    )
  })
  return { commands, orphaned }
}

const hasBoundConnector = computed(() =>
  activeElements.value.some((element) => getBoundTargetIds(element.connector).length),
)

const disconnectConnectors = () => {
  const commands = activeElements.value
    .filter((element) => !element.locked && getBoundTargetIds(element.connector).length)
    .map((element) =>
      editElementCommand({
        slideId: currentSlide.value.clientId,
        elementIds: [element.id],
        property: 'connector',
        oldValue: element.connector,
        newValue: { ...element.connector, start: null, end: null },
      }),
    )
  if (!commands.length) return
  commandHistory.execute(
    batchCommand({
      slideId: currentSlide.value.clientId,
      elementIds: activeElementIds.value,
      commands,
    }),
  )
}

const deleteElements = (e, ids) => {
  const targetIds = (ids || activeElementIds.value).filter((id) => !findSlideElement(id)?.locked)
  if (!targetIds.length) return
  resetFocus()
  const detach = getDetachCommands(targetIds)
  const idsToDelete = [...targetIds, ...detach.orphaned]
  let commands = [...detach.commands]

  idsToDelete.forEach((id) => {
    const element = currentSlide.value.elements.find((el) => el.id === id)
    if (!element) return
    commands.push(
      removeElementCommand({
        slideId: currentSlide.value.clientId,
        element,
      }),
    )
  })

  if (!commands.length) return

  const elementsCopy = JSON.parse(JSON.stringify(currentSlide.value.elements))
  const normalizedElements = normalizeZIndices(
    elementsCopy.filter((el) => !idsToDelete.includes(el.id)),
  )

  normalizedElements.forEach((el) => {
    commands.push(
      editElementCommand({
        slideId: currentSlide.value.clientId,
        elementIds: [el.id],
        property: 'zIndex',
        oldValue: currentSlide.value.elements.find((e) => e.id === el.id).zIndex,
        newValue: el.zIndex,
      }),
    )
  })

  commandHistory.execute(
    batchCommand({
      slideId: currentSlide.value.clientId,
      elementIds: idsToDelete,
      commands,
    }),
  )
}

const selectableIds = (ids) => {
  const unlocked = ids.filter((id) => !findSlideElement(id)?.locked)
  return unlocked.length ? unlocked : ids
}

const selectAllElements = (e) => {
  e?.preventDefault()
  activeElementIds.value = selectableIds(currentSlide.value.elements.map((el) => el.id))
}

const resetFocus = () => {
  focusElementId.value = null
  if (!activeElementIds.value.length) return

  activeElementIds.value = []
  pairElementId.value = null
}

const exitTextEditing = () => {
  focusElementId.value = null
}

const getElementPosition = (elementId) => {
  const elementDiv = getElementDiv(elementId)
  if (!elementDiv) return { left: 0, top: 0, right: 0, bottom: 0 }

  const elementRect = elementDiv.getBoundingClientRect()

  const elementLeft = (elementRect.left - slideBounds.left) / slideBounds.scale
  const elementTop = (elementRect.top - slideBounds.top) / slideBounds.scale
  const elementRight = elementLeft + elementRect.width / slideBounds.scale
  const elementBottom = elementTop + elementRect.height / slideBounds.scale

  return {
    left: elementLeft,
    top: elementTop,
    right: elementRight,
    bottom: elementBottom,
  }
}

const getElementLayoutPosition = (element) => {
  const elementDiv = getElementDiv(element.id)

  const left = element.left + interactionOffset.left
  const top = element.top + interactionOffset.top

  if (!elementDiv) {
    return {
      left,
      top,
      right: left + (element.width || 0),
      bottom: top + (element.height || 0),
    }
  }

  return {
    left,
    top,
    right: left + elementDiv.offsetWidth,
    bottom: top + elementDiv.offsetHeight,
  }
}

const isWithinOverlappingBounds = (outer, inner) => {
  const { left: outerLeft, top: outerTop, right: outerRight, bottom: outerBottom } = outer
  const { left: innerLeft, top: innerTop, right: innerRight, bottom: innerBottom } = inner

  const withinWidth =
    (outerRight >= innerLeft && outerLeft <= innerLeft) ||
    (innerRight >= outerLeft && innerLeft <= outerLeft)

  const withinHeight =
    (outerBottom >= innerTop && outerTop <= innerTop) ||
    (innerBottom >= outerTop && innerTop <= outerTop)

  return withinWidth && withinHeight
}

const getRenderedWidth = (elementId) => {
  const elementDiv = getElementDiv(elementId)
  if (!elementDiv) return null
  return elementDiv.getBoundingClientRect().width / slideBounds.scale
}

const addFixedWidthToElement = () => {
  const width = getRenderedWidth(activeElement.value.id)
  if (width == null) return

  markTurnedFixed(activeElement.value.id)
  activeElement.value.width = width
  askLivePush()
}

const getAnchorFactor = (elementDiv) => {
  const blocks = [...elementDiv.querySelectorAll('p')]
  const aligns = new Set(blocks.map((block) => getComputedStyle(block).textAlign))
  if (aligns.size !== 1) return 0

  const align = aligns.values().next().value
  if (align === 'center') return 0.5
  return align === 'right' ? 1 : 0
}

const setFixedWidth = () => {
  const element = activeElement.value
  if (!element || element.width) return

  const width = getRenderedWidth(element.id)
  if (width == null) return

  commandHistory.execute(
    editElementCommand({
      slideId: currentSlide.value.clientId,
      elementIds: [element.id],
      property: 'width',
      oldValue: null,
      newValue: width,
    }),
  )
  resetGrowthBaseline()
}

const setAutoWidth = async () => {
  const element = activeElement.value
  if (!element?.width) return

  const slideId = currentSlide.value.clientId
  const elementDiv = getElementDiv(element.id)
  const width = element.width
  const commands = [
    editElementCommand({
      slideId,
      elementIds: [element.id],
      property: 'width',
      oldValue: width,
      newValue: null,
    }),
  ]

  const anchorFactor = elementDiv ? getAnchorFactor(elementDiv) : 0
  if (anchorFactor) {
    const left = element.left
    element.width = null
    await nextTick()
    const autoWidth = getRenderedWidth(element.id) ?? width
    element.width = width

    commands.push(
      editElementCommand({
        slideId,
        elementIds: [element.id],
        property: 'left',
        oldValue: left,
        newValue: left + (width - autoWidth) * anchorFactor,
      }),
    )
  }

  commandHistory.execute(batchCommand({ slideId, elementIds: [element.id], commands }))
  await resetGrowthBaseline()
}

const ensureExplicitHeight = (element) => {
  if (!element || !['image', 'video'].includes(element.type)) return
  if (element.height) return
  const elementDiv = getElementDiv(element.id)
  if (!elementDiv) return
  element.height = elementDiv.offsetHeight
}

const { initTextEditor, activeEditor, showFirstEditableStyles } = useTextEditor()
let editorOldText = ''

const getEditorHTML = () => {
  const html = activeEditor.value.getHTML()
  return patchEmptyParagraphs(html)
}

const updateElementContent = (element) => {
  const { updatedHTML } = getEditorHTML()
  const currentText = activeEditor.value.getText()

  if (editorOldText == currentText && element.content == updatedHTML) return

  const refCommands = getCommandsToUpdateElementRefId(element) || []
  if (refCommands.length) {
    commandHistory.execute(
      batchCommand({
        slideId: currentSlide.value.clientId,
        elementIds: [element.id],
        commands: refCommands,
        skipJumpOnExecute: true,
      }),
    )
  }

  element.content = updatedHTML
  editorOldText = currentText

  askLivePush()
}

const isEditorEmpty = (element) => {
  if (element.type === 'table') return !hasTableNode(activeEditor.value.state.doc)
  return !activeEditor.value.getText().replace(/[\u200B\t ]/g, '')
}

const blurAndSaveContent = (element) => {
  activeEditor.value.setEditable(false)
  if (activeEditor.value.isFocused) activeEditor.value.commands.blur()

  if (isLive() && !isTextEditedHere()) return

  if (!isEditorEmpty(element)) return updateElementContent(element)

  if (isLive() && !wasLastTextChangeHere()) return

  if (element.type === 'shape') {
    if (element.content) {
      element.content = null
      askLivePush()
    }
  } else {
    deleteElements(null, [element.id])
  }
}

const flushPendingBlur = () => {
  const element = activeElement.value
  if (!activeEditor.value || !['text', 'table', 'shape'].includes(element?.type)) return
  blurAndSaveContent(element)
}

const setEditableState = () => {
  activeEditor.value.setEditable(true)
  activeEditor.value.commands.focus()

  if (activeElement.value?.type === 'table') return

  activeEditor.value.commands.setTextSelection({
    from: 0,
    to: activeEditor.value.state.doc.content.size,
  })
}

const startTextEditing = (text = '') => {
  const element = activeElement.value
  focusElementId.value = element.id

  if (element.type === 'text') {
    if (!activeEditor.value) return
    setEditableState()
    if (text) activeEditor.value.commands.insertContent(text)
    return
  }
  if (!text) return

  const stop = watch(activeEditor, (editor) => {
    if (!editor) return
    stop()
    editor.on('create', () => editor.commands.insertContent(text))
  })
}

const initEditorForElement = (element) => {
  if (['text', 'table'].includes(element?.type)) {
    initTextEditor(
      element.id,
      element.content,
      focusElementId.value == element.id,
      element.locked ? null : element.editorMetadata?.lineHeight,
    )
  }
}

const replaceEditor = (fn) => {
  activeEditor.value?.destroy()
  activeEditor.value = null

  return nextTick(() => {
    fn?.()
    editorOldText = activeEditor.value?.getText()
  })
}

const initShapeEditor = (element) =>
  replaceEditor(() =>
    initTextEditor(element.id, element.content || getInitialShapeTextContent(element), true),
  )

watch(
  () => activeElement.value,
  (element, oldElement) => {
    if (['text', 'table', 'shape'].includes(oldElement?.type) && activeEditor.value) {
      blurAndSaveContent(oldElement)
    }
    replaceEditor(() => initEditorForElement(element))
  },
)

watch([activeElementIds, () => firstEditableElement.value?.content, activeEditor], () => {
  if (!activeEditor.value && isMultiSelection.value) showFirstEditableStyles()
})

watch(
  () => focusElementId.value,
  (id, oldId) => {
    if (id) {
      const element = findSlideElement(id)
      if (element?.type === 'shape') initShapeEditor(element)
    } else if (oldId && activeEditor.value) {
      if (activeElement.value?.id !== oldId) return
      const oldElement = findSlideElement(oldId)
      if (!['text', 'table', 'shape'].includes(oldElement?.type)) return
      blurAndSaveContent(oldElement)
      if (oldElement.type === 'shape') replaceEditor()
      else replaceEditor(() => initEditorForElement(findSlideElement(oldId)))
    }
  },
)

watch(
  () => !!focusElementId.value && !!findSlideElement(focusElementId.value)?.locked,
  (locked) => {
    if (locked) nextTick(exitTextEditing)
  },
)

const normalizeZIndices = (elements) => {
  const els = cloneObj(elements).sort((a, b) => {
    const zIndexA = a.zIndex || 1
    const zIndexB = b.zIndex || 1

    return zIndexA - zIndexB
  })

  els.forEach((el, index) => {
    el.zIndex = index + 1
  })

  elements.forEach((el) => {
    const updatedElement = els.find((e) => e.id == el.id)
    el.zIndex = updatedElement.zIndex
  })

  return elements
}

const cropSelectionToFitContent = (elementIds) => {
  if (!elementIds.every((id) => findSlideElement(id))) return

  let l = 10000,
    t = 10000,
    r = 0,
    b = 0

  const isRoutedWithin = (element) => {
    const boundIds = getBoundTargetIds(element.connector)
    return boundIds.length == 2 && boundIds.every((id) => elementIds.includes(id))
  }
  const boundedIds = elementIds.filter((id) => !isRoutedWithin(findSlideElement(id)))

  boundedIds.forEach((id) => {
    const element = currentSlide.value.elements.find((el) => el.id === id)
    const useLayoutBounds = boundedIds.length == 1

    const {
      left: elementLeft,
      top: elementTop,
      right: elementRight,
      bottom: elementBottom,
    } = useLayoutBounds ? getElementLayoutPosition(element) : getElementPosition(id)

    if (elementLeft < l) l = elementLeft
    if (elementTop < t) t = elementTop
    if (elementRight > r) r = elementRight
    if (elementBottom > b) b = elementBottom
  })

  updateSelectionBounds({
    left: l,
    top: t,
    width: r - l,
    height: b - t,
  })
}

const flipElements = (direction) => {
  if (isSelectionLocked.value) return

  const property = direction == 'horizontal' ? 'invertX' : 'invertY'

  const flippable = activeElements.value.filter(
    (element) => !getBoundTargetIds(element.connector).length && !element.points,
  )
  const commands = flippable.map((element) => {
    const current = element[property]
    return editElementCommand({
      slideId: currentSlide.value.clientId,
      elementIds: [element.id],
      property,
      oldValue: current,
      newValue: !current || current == 1 ? -1 : 1,
    })
  })
  if (!commands.length) return

  commandHistory.execute(
    batchCommand({
      slideId: currentSlide.value.clientId,
      elementIds: activeElementIds.value,
      commands,
    }),
  )
}

const getElementCenter = (axis) => {
  let elementStart, elementSize, slideStart

  if (axis == 'X') {
    elementStart = selectionBounds.left
    elementSize = selectionBounds.width
    slideStart = slideBounds.left
  } else {
    elementStart = selectionBounds.top
    elementSize = selectionBounds.height
    slideStart = slideBounds.top
  }

  elementStart = elementStart * slideBounds.scale + slideStart
  elementSize *= slideBounds.scale

  return elementStart + elementSize / 2
}

export {
  activeElementIds,
  focusElementId,
  pairElementId,
  pendingShapeType,
  pendingShapePreset,
  dragOccurred,
  activeElements,
  activeElement,
  firstEditableElement,
  isMultiSelection,
  hasTextContent,
  isTextSelection,
  isSelectionLocked,
  hasLockedElements,
  hasUnlockedElements,
  toggleLock,
  lockAll,
  unlockAll,
  setActiveElements,
  resetFocus,
  flushPendingBlur,
  exitTextEditing,
  addTextElement,
  addMediaElement,
  addShapeElement,
  addTableElement,
  duplicateElements,
  deleteElements,
  hasBoundConnector,
  disconnectConnectors,
  selectAllElements,
  selectableIds,
  getElementPosition,
  addFixedWidthToElement,
  setFixedWidth,
  setAutoWidth,
  ensureExplicitHeight,
  getNaturalAspectRatio,
  setEditableState,
  startTextEditing,
  replaceMediaElement,
  normalizeZIndices,
  isWithinOverlappingBounds,
  flipElements,
  findSlideElement,
  getInitialShapeTextContent,
  getEmptyTableCells,
  getInitialTableContent,
  cropSelectionToFitContent,
  getElementCenter,
  getShapeDefaults,
  rememberMarkers,
  measureHTMLList,
}
