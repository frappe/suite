<template>
  <div ref="slideContainer" class="relative flex size-full overflow-clip" @dragenter="showOverlay">
    <div
      ref="slideRef"
      :style="slideStyles"
      :class="slideClasses"
      @contextmenu.capture="(e) => elementContextMenuRef?.handleContextMenu(e)"
    >
      <ElementContextMenu ref="elementContextMenu">
        <SelectionBox
          v-if="!inReadonlyMode"
          ref="selectionBox"
          :is-dragging
          @mousedown="(e) => handleMouseDown(e)"
        />

        <MarqueeOverlay v-if="!inReadonlyMode" @set-is-selecting="(val) => (isSelecting = val)" />

        <ShapeDrawOverlay v-if="!inReadonlyMode" />

        <CropOverlay v-if="!inReadonlyMode" />

        <ConnectorPorts v-if="!inReadonlyMode" />

        <SnapGuides :ongoing-interaction="hasOngoingInteraction" :active-guides="activeGuides" />

        <SlideElement
          v-for="element in currentSlide?.elements"
          :key="`editor-${element.id}`"
          :ref="(comp) => registerElementDiv(element.id, comp && '$el' in comp ? comp.$el : null)"
          mode="editor"
          :element
          :data-index="element.id"
          :highlight="highlightElement(element)"
          @mousedown="(e) => handleMouseDown(e, element)"
          @mouseenter="hoveredElementId = element.id"
          @mouseleave="hoveredElementId = null"
        />
      </ElementContextMenu>

      <p
        v-if="currentSlide?.compositePlaceholder === 'failed'"
        class="pointer-events-none absolute inset-0 flex items-center justify-center text-lg text-ink-gray-5"
      >
        {{ translate("Couldn't load this slide. Reload to try again.") }}
      </p>

      <PeerOutlines :scale />

      <OverflowContentOverlay />
    </div>
    <DropTargetOverlay v-show="mediaDragOver" @hide-overlay="hideOverlay" />
  </div>
</template>

<script setup lang="ts">
import { useResizeObserver } from '@vueuse/core'
import {
  computed,
  inject,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  provide,
  ref,
  useTemplateRef,
  watch,
  type CSSProperties,
  type Ref,
} from 'vue'

import ConnectorPorts from '@/apps/slides/components/ConnectorPorts.vue'
import CropOverlay from '@/apps/slides/components/CropOverlay.vue'
import DropTargetOverlay from '@/apps/slides/components/DropTargetOverlay.vue'
import ElementContextMenu from '@/apps/slides/components/ElementContextMenu.vue'
import MarqueeOverlay from '@/apps/slides/components/MarqueeOverlay.vue'
import OverflowContentOverlay from '@/apps/slides/components/OverflowContentOverlay.vue'
import PeerOutlines from '@/apps/slides/components/PeerOutlines.vue'
import SelectionBox from '@/apps/slides/components/SelectionBox.vue'
import ShapeDrawOverlay from '@/apps/slides/components/ShapeDrawOverlay.vue'
import SlideElement from '@/apps/slides/components/SlideElement.vue'
import SnapGuides from '@/apps/slides/components/SnapGuides.vue'
import { useCornerRadius } from '@/apps/slides/composables/useCornerRadius'
import { useDragAndDrop } from '@/apps/slides/composables/useDragAndDrop'
import { useNavigationPanel } from '@/apps/slides/composables/useNavigationPanel'
import { usePanAndZoom } from '@/apps/slides/composables/usePanAndZoom'
import { useResizer } from '@/apps/slides/composables/useResizer'
import { useRotator } from '@/apps/slides/composables/useRotator'
import { useSnapping } from '@/apps/slides/composables/useSnapping'
import { handleCopy, handleCut, handlePaste } from '@/apps/slides/stores/copyPaste'
import {
  activeElement,
  activeElementIds,
  activeElements,
  addFixedWidthToElement,
  cropSelectionToFitContent,
  dragOccurred,
  duplicateElements,
  ensureExplicitHeight,
  findSlideElement,
  focusElementId,
  isSelectionLocked,
  pairElementId,
  setEditableState,
} from '@/apps/slides/stores/element'
import { getElementDiv, registerElementDiv } from '@/apps/slides/stores/elementRegistry'
import {
  bindPreview,
  commitInteraction,
  getBindableAt,
  getTargetBox,
  interactionOffset,
  pendingConnector,
  pendingPoints,
  resetInteractionOffset,
} from '@/apps/slides/stores/interaction'
import {
  currentSlide,
  selectionBounds,
  slideBounds,
  slideIndex,
  updateSelectionBounds,
} from '@/apps/slides/stores/slide'
import type { ConnectorConfig, ConnectorEnd, SlideElementData } from '@/apps/slides/types'
import {
  getBoundTargetIds,
  getConnectorEndpoints,
  getLineEndpoints,
  routeConnector,
  snapToPort,
} from '@/apps/slides/utils/connectors'
import { selectionColor } from '@/apps/slides/utils/constants'
import { isCmdOrCtrl } from '@/apps/slides/utils/helpers'
import {
  getMinSizeForElement,
  getResizedBox,
  getResizedLine,
  getResizedTextBox,
  getRotatedBoundingBox,
  isAspectLocked,
} from '@/apps/slides/utils/resize'
import { getMinTableWidth } from '@/apps/slides/utils/tableWidths'
import { translate } from '@/platform/translation'

interface BoxBounds {
  left: number
  top: number
  width: number
  height: number
}

interface ResizeStartBounds extends BoxBounds {
  rotation: number
  type: string | undefined
  minWidth: number
}

interface Point {
  x: number
  y: number
}

const props = withDefaults(
  defineProps<{
    fit?: boolean
  }>(),
  {
    fit: false,
  },
)

const emit = defineEmits<{
  'update:hasOngoingInteraction': [value: boolean]
}>()

const inReadonlyMode = inject<Ref<boolean>>('inReadonlyMode', ref(false))
const ownsKeyboard = inject<() => boolean>('ownsKeyboard', () => true)

const slideContainerRef = useTemplateRef<HTMLDivElement>('slideContainer')
const slideRef = useTemplateRef<HTMLDivElement>('slideRef')
const selectionBoxRef = useTemplateRef<InstanceType<typeof SelectionBox>>('selectionBox')
const elementContextMenuRef =
  useTemplateRef<InstanceType<typeof ElementContextMenu>>('elementContextMenu')

const { isDragging, positionDelta, startDragging } = useDragAndDrop()

const {
  isResizing,
  isShiftHeld,
  isAltHeld,
  isMetaHeld,
  pointerDelta,
  currentResizer,
  resizeCursor,
  startResize,
} = useResizer()

const { isRotating, rotationDelta, startRotate } = useRotator()

const { isRounding, maxRadius, startRound } = useCornerRadius()

const hoveredElementId = ref<string | null>(null)
const isHovered = computed(() => hoveredElementId.value === activeElement.value?.id)
const setHovered = (id: string | null) => (hoveredElementId.value = id)

const hasOngoingInteraction = computed(
  () => isDragging.value || isResizing.value || isRotating.value,
)

const { activeGuides, snapForDrag, snapForResize } = useSnapping(
  selectionBoxRef,
  currentResizer,
  hasOngoingInteraction,
)

const SLIDE_WIDTH = 960
const SLIDE_HEIGHT = 540
const MAX_EDIT_SCALE = 900 / SLIDE_WIDTH

const FIT_MARGIN = 16
const EDIT_MARGIN_X = 32
const EDIT_MARGIN_Y = 80
const NAVIGATION_PANEL_WIDTH = 224
const PROPERTIES_PANEL_WIDTH = 288

const { isNavigationPanelOpen } = useNavigationPanel()
const containerSize = ref({ width: 0, height: 0 })
useResizeObserver(slideContainerRef, ([entry]) => {
  if (!entry) return
  containerSize.value = { width: entry.contentRect.width, height: entry.contentRect.height }
})

const visibleArea = computed(() => {
  const { width, height } = containerSize.value
  if (props.fit) return { left: 0, width, height }
  const left = isNavigationPanelOpen.value ? NAVIGATION_PANEL_WIDTH : 0
  const right = inReadonlyMode.value ? 0 : PROPERTIES_PANEL_WIDTH
  return { left, width: width - left - right, height }
})

const scaleToFit = (marginX: number, marginY: number) => {
  const { width, height } = visibleArea.value
  if (!width || !height) return MAX_EDIT_SCALE
  return Math.max(
    0.1,
    Math.min((width - marginX * 2) / SLIDE_WIDTH, (height - marginY * 2) / SLIDE_HEIGHT),
  )
}

const fitScale = computed(() => scaleToFit(FIT_MARGIN, FIT_MARGIN))
const editScale = computed(() => Math.min(scaleToFit(EDIT_MARGIN_X, EDIT_MARGIN_Y), MAX_EDIT_SCALE))

const {
  allowPanAndZoom,
  baseScale,
  transform: pannedTransform,
  transformOrigin: pannedTransformOrigin,
} = usePanAndZoom(slideContainerRef, slideRef, editScale)

watch(
  () => props.fit,
  (fit) => {
    allowPanAndZoom.value = !fit
  },
  { immediate: true },
)

const transform = computed(() =>
  props.fit ? `matrix(${fitScale.value}, 0, 0, ${fitScale.value}, 0, 0)` : pannedTransform.value,
)
const transformOrigin = computed(() => (props.fit ? '0 0' : pannedTransformOrigin.value))

const slidePosition = computed(() => {
  const scale = props.fit ? fitScale.value : baseScale.value
  const { left, width, height } = visibleArea.value
  return {
    left: `${left + (width - SLIDE_WIDTH * scale) / 2}px`,
    top: `${(height - SLIDE_HEIGHT * scale) / 2}px`,
  }
})

const slideClasses = computed(() => {
  const classes = [
    'absolute',
    'h-[540px]',
    'w-[960px]',
    'rounded-4',
    'border',
    'border-outline-gray-1',
    'shadow-sm',
  ]

  const outlineClasses = mediaDragOver.value ? ['outline', 'outline-2'] : []

  return [...classes, outlineClasses]
})

const isSelecting = ref(false)

const getSlideCursor = () => {
  if (isDragging.value) return 'move'
  if (isSelecting.value) return 'crosshair'
  if (resizeCursor.value) return resizeCursor.value

  return 'default'
}

const highlightElement = (element: SlideElementData) => {
  const toHighlight =
    activeElementIds.value.length > 1 && activeElementIds.value.includes(element.id)
  const isAutoBindTarget =
    bindPreview.value?.anchor === 'auto' && bindPreview.value.elementId === element.id
  return toHighlight || pairElementId.value == element.id || isAutoBindTarget
}

const slideStyles = computed<CSSProperties>(() => ({
  ...slidePosition.value,
  transformOrigin: transformOrigin.value,
  transform: transform.value,
  backgroundColor: currentSlide.value?.background || '#ffffff',
  outlineColor: selectionColor,
  cursor: getSlideCursor(),
  zIndex: 0,
}))

const mediaDragOver = ref(false)

const showOverlay = (e: DragEvent) => {
  e.preventDefault()
  if (inReadonlyMode.value) return
  mediaDragOver.value = true
}

const hideOverlay = () => {
  mediaDragOver.value = false
}

const triggerSelection = (e: MouseEvent, id: string | null | undefined) => {
  if (!id) return

  if (activeElementIds.value.includes(id)) {
    if (
      activeElement.value &&
      activeElement.value.type &&
      ['text', 'table'].includes(activeElement.value.type) &&
      !activeElement.value.locked
    ) {
      focusElementId.value = id
      setEditableState()
    }
    return
  }

  if (isCmdOrCtrl(e) || e.shiftKey) {
    if (activeElementIds.value.length && !!findSlideElement(id)?.locked !== isSelectionLocked.value)
      return
    activeElementIds.value = [...activeElementIds.value, id]
  } else {
    activeElementIds.value = [id]
  }

  focusElementId.value = null
}

const handleMouseUp = (e: MouseEvent, id: string | null | undefined) => {
  pairElementId.value = null

  if (!isDragging.value) triggerSelection(e, id)
}

const triggerDrag = (e: MouseEvent, id: string | null | undefined) => {
  if (id ? findSlideElement(id)?.locked : isSelectionLocked.value) return

  const notEditable = id && focusElementId.value !== id
  const isMultiSelect = activeElementIds.value.length > 1
  const isNotInSelection = id && !activeElementIds.value.includes(id)

  if (isMultiSelect && isNotInSelection) return

  if (notEditable || isMultiSelect) {
    dragOccurred.value = true
    startDragging(e)

    if (id && !isMultiSelect && activeElementIds.value[0] !== id) {
      activeElementIds.value = [id]
      focusElementId.value = null

      cropSelectionToFitContent([id])
    }

    dragStartBounds = {
      left: selectionBounds.left,
      top: selectionBounds.top,
    }
  }
}

const DRAG_START_THRESHOLD = 4

const watchForDragIntent = (downEvent: MouseEvent, id: string | null | undefined) => {
  const cancelDragIntent = () => {
    window.removeEventListener('mousemove', detectDrag)
    window.removeEventListener('mouseup', cancelDragIntent)
  }

  const detectDrag = (moveEvent: MouseEvent) => {
    if (!moveEvent.buttons) return cancelDragIntent()

    const dx = moveEvent.clientX - downEvent.clientX
    const dy = moveEvent.clientY - downEvent.clientY
    if (Math.hypot(dx, dy) < DRAG_START_THRESHOLD) return

    cancelDragIntent()

    triggerDrag(downEvent, id)
  }

  window.addEventListener('mousemove', detectDrag)
  window.addEventListener('mouseup', cancelDragIntent)
}

const duplicateAndDrag = (e: MouseEvent, id: string | null | undefined) => {
  if (isSelectionLocked.value) return

  duplicateElements(e, activeElements.value, slideIndex.value, false).then(() => {
    watchForDragIntent(e, id)
  })
}

const findElementUnderPointer = (e: MouseEvent) => {
  if (!(e.target instanceof Element) || !e.target.matches('[data-selection-box]')) return null

  for (const node of document.elementsFromPoint(e.clientX, e.clientY)) {
    if (!slideRef.value?.contains(node)) continue

    const id = node.closest('[data-index]')?.getAttribute('data-index')
    if (!id) continue

    return activeElementIds.value.includes(id) ? null : id
  }
  return null
}

const handleMouseDown = (e: MouseEvent, element?: SlideElementData) => {
  if (inReadonlyMode.value || e.button == 2) return

  e.stopPropagation()
  e.preventDefault()

  dragOccurred.value = false

  if (e.altKey) return duplicateAndDrag(e, element?.id)

  const id = element?.id ?? findElementUnderPointer(e)

  watchForDragIntent(e, id)

  window.addEventListener('mouseup', () => handleMouseUp(e, id), { once: true })
}

const scale = computed(() => {
  const matrix = transform.value?.match(/matrix\((.+)\)/)
  if (!matrix) return 1
  return parseFloat(matrix[1].split(', ')[0])
})

const activeDiv = computed(() => {
  if (activeElementIds.value.length != 1) return null
  return getElementDiv(activeElementIds.value[0])
})

useResizeObserver(activeDiv, (entries) => {
  const entry = entries[0]
  if (!activeElement.value || !entry) return

  const { width, height } = entry.contentRect

  updateSelectionBounds({
    width: width,
    height: height,
    left: activeElement.value.left + interactionOffset.left,
    top: activeElement.value.top + interactionOffset.top,
  })
})

let dragStartBounds: { left: number; top: number } | null = null

const snapRotatedPosition = (target: BoxBounds, rotation: number) => {
  const boundingBox = getRotatedBoundingBox(target, rotation)
  const snapped = snapForDrag(boundingBox)
  return {
    left: target.left + (snapped.left - boundingBox.left),
    top: target.top + (snapped.top - boundingBox.top),
  }
}

const handlePositionChange = (total: { left: number; top: number }) => {
  if (!dragStartBounds) return

  const scale = slideBounds.scale || 1
  const target = {
    left: dragStartBounds.left + total.left / scale,
    top: dragStartBounds.top + total.top / scale,
    width: selectionBounds.width,
    height: selectionBounds.height,
  }
  const rotation = activeElement.value?.rotation
  const desired = rotation ? snapRotatedPosition(target, rotation) : snapForDrag(target)

  interactionOffset.left = desired.left - dragStartBounds.left
  interactionOffset.top = desired.top - dragStartBounds.top
  updateSelectionBounds({ left: desired.left, top: desired.top })
}

let resizeStartBounds: ResizeStartBounds | null = null

const startElementResize = (e: MouseEvent, resizer: string) => {
  ensureExplicitHeight(activeElement.value)

  resizeStartBounds = {
    left: selectionBounds.left,
    top: selectionBounds.top,
    width: selectionBounds.width,
    height: selectionBounds.height,
    rotation: activeElement.value?.rotation || 0,
    type: activeElement.value?.type,
    minWidth: Math.max(
      getMinSizeForElement(activeElement.value?.type).width,
      getMinTableWidth(activeElement.value?.content),
    ),
  }

  startResize(e, resizer)
}

const setOffsetFromBox = (box: BoxBounds) => {
  if (!resizeStartBounds) return
  interactionOffset.left = box.left - resizeStartBounds.left
  interactionOffset.top = box.top - resizeStartBounds.top
  interactionOffset.width = box.width - resizeStartBounds.width
  interactionOffset.height = box.height - resizeStartBounds.height

  updateSelectionBounds({ left: box.left, top: box.top, width: box.width, height: box.height })
}

const resizeBox = (cursorMovement: Point) => {
  if (!resizeStartBounds) return
  const keepAspect = isShiftHeld.value
  const fromCenter = isAltHeld.value
  const box = getResizedBox(resizeStartBounds, currentResizer.value, cursorMovement, {
    keepAspect,
    fromCenter,
  })
  if (!box) return

  const axes = isAspectLocked(resizeStartBounds.type) ? ['x'] : ['x', 'y']
  const skipSnap = resizeStartBounds.rotation || keepAspect || fromCenter
  const snappedBox = skipSnap ? box : snapForResize(box, { axes })
  setOffsetFromBox(snappedBox)
}

const PORT_SNAP_RADIUS = 14

const boxFor = (bound: ConnectorEnd | null | undefined) => bound && getTargetBox(bound.elementId)

const bindDraggedEnd = (
  line: SlideElementData,
  end: 'start' | 'end',
  cursor: Point,
): ConnectorConfig => {
  const existing = line.connector
  const other = existing?.[end === 'start' ? 'end' : 'start']
  const target = isMetaHeld.value ? null : getBindableAt(cursor, [line.id, other?.elementId])
  const anchor = target
    ? snapToPort(target.box, cursor, PORT_SNAP_RADIUS / (slideBounds.scale || 1)) || 'auto'
    : null
  const bound: ConnectorEnd | null =
    target && anchor ? { elementId: target.elementId, anchor } : null
  bindPreview.value = bound

  const connector: ConnectorConfig = {
    route: existing?.route ?? 'straight',
    start: end === 'start' ? bound : (existing?.start ?? null),
    end: end === 'end' ? bound : (existing?.end ?? null),
  }
  pendingConnector.value = connector
  return connector
}

const draggedEnd = (): 'start' | 'end' => (currentResizer.value === 'line-left' ? 'start' : 'end')

const routeDraggedEnd = (box: BoxBounds & { rotation: number }, cursorMovement: Point) => {
  const line = activeElement.value
  const end = draggedEnd()
  const grabbed = getLineEndpoints(line)[end]
  const cursor = { x: grabbed.x + cursorMovement.x, y: grabbed.y + cursorMovement.y }

  const connector = bindDraggedEnd(line, end, cursor)
  if (!getBoundTargetIds(connector).length) return box

  return routeConnector(
    { ...line, ...box, connector },
    boxFor(connector.start),
    boxFor(connector.end),
  )
}

const resizeElbowEnd = (cursorMovement: Point) => {
  const line = activeElement.value
  const end = draggedEnd()
  const grabbed = getConnectorEndpoints(line)[end]
  const cursor = { x: grabbed.x + cursorMovement.x, y: grabbed.y + cursorMovement.y }

  const connector = bindDraggedEnd(line, end, cursor)
  const points = [...line.points]
  points[end === 'start' ? 0 : points.length - 1] = {
    x: cursor.x - line.left,
    y: cursor.y - line.top,
  }
  const box = routeConnector(
    { ...line, connector, points },
    boxFor(connector.start),
    boxFor(connector.end),
  )
  setOffsetFromBox(box)
  pendingPoints.value = box.points ?? null
}

const resizeLine = (cursorMovement: Point) => {
  if (!resizeStartBounds) return
  if (activeElement.value.points) return resizeElbowEnd(cursorMovement)

  const resized = getResizedLine(resizeStartBounds, currentResizer.value, cursorMovement, {
    snapAngle: isShiftHeld.value,
  })
  const box = activeElement.value.connector ? routeDraggedEnd(resized, cursorMovement) : resized

  setOffsetFromBox(box)
  rotationDelta.value = box.rotation - resizeStartBounds.rotation
}

const setOffsetFromTextBox = (box: { left: number; width: number }) => {
  if (!resizeStartBounds) return
  interactionOffset.width = box.width - resizeStartBounds.width
  interactionOffset.left = box.left - resizeStartBounds.left
}

const resizeText = (cursorMovement: Point) => {
  if (!resizeStartBounds) return
  if (!activeElement.value.width) addFixedWidthToElement()

  const box = getResizedTextBox(resizeStartBounds, currentResizer.value, cursorMovement)
  const snappedBox = snapForResize(box, { axes: ['x'] })

  const minWidth = resizeStartBounds.minWidth
  if (snappedBox.width < minWidth) {
    if (currentResizer.value === 'text-left') {
      snappedBox.left = snappedBox.left + snappedBox.width - minWidth
    }
    snappedBox.width = minWidth
  }

  setOffsetFromTextBox(snappedBox)
}

const handleResize = () => {
  if (!resizeStartBounds) return

  const scale = slideBounds.scale || 1
  const cursorMovement = {
    x: pointerDelta.value.x / scale,
    y: pointerDelta.value.y / scale,
  }
  const handle = currentResizer.value
  if (handle === 'text-left' || handle === 'text-right') return resizeText(cursorMovement)
  if (handle === 'line-left' || handle === 'line-right') return resizeLine(cursorMovement)
  resizeBox(cursorMovement)
}

const updateSlideBounds = () => {
  if (!slideRef.value) return
  const slideRect = slideRef.value.getBoundingClientRect()

  slideBounds.width = slideRect.width
  slideBounds.height = slideRect.height
  slideBounds.left = slideRect.left
  slideBounds.top = slideRect.top
  slideBounds.scale = scale.value
}

const handleSlideTransform = () => {
  nextTick(() => {
    updateSlideBounds()
  })
}

watch(
  () => activeElementIds.value,
  (newVal) => {
    selectionBoxRef.value?.handleSelectionChange(newVal)
  },
)

watch(
  () => transform.value,
  () => {
    if (!transform.value) return
    handleSlideTransform()
  },
)

watch(slidePosition, handleSlideTransform)

watch(
  () => positionDelta.value,
  (total) => {
    handlePositionChange(total)
  },
)

watch(
  () => pointerDelta.value,
  () => handleResize(),
)

const onCopy = (event: ClipboardEvent) => handleCopy(event, ownsKeyboard)
const onCut = (event: ClipboardEvent) => handleCut(event, ownsKeyboard)
const onPaste = (event: ClipboardEvent) => handlePaste(event, ownsKeyboard)

const initSlideAndListeners = () => {
  if (!slideRef.value) return

  updateSlideBounds()

  document.addEventListener('copy', onCopy)
  document.addEventListener('cut', onCut)
  document.addEventListener('paste', onPaste)
  window.addEventListener('resize', updateSlideBounds)
}

const clearListeners = () => {
  document.removeEventListener('copy', onCopy)
  document.removeEventListener('cut', onCut)
  document.removeEventListener('paste', onPaste)
  window.removeEventListener('resize', updateSlideBounds)
}

onMounted(() => initSlideAndListeners())

onActivated(() => initSlideAndListeners())

onDeactivated(() => clearListeners())

onBeforeUnmount(() => clearListeners())

provide('slideDiv', slideRef)
provide('slideContainerDiv', slideContainerRef)
provide('resizer', {
  currentResizer,
  startResize: startElementResize,
})
provide('rotator', {
  startRotate,
})
provide('cornerRadius', {
  startRound,
  maxRadius,
  isRounding,
  isHovered,
  setHovered,
})

const applyInteractionOffsets = () => {
  pairElementId.value = null
  requestAnimationFrame(() => {
    commitInteraction()
  })
}

watch(
  () => hasOngoingInteraction.value,
  (newVal, oldVal) => {
    if (!oldVal && newVal) resetInteractionOffset()
    if (oldVal && !newVal) applyInteractionOffsets()
    emit('update:hasOngoingInteraction', newVal)
  },
)
</script>
