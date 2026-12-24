<script setup lang="ts">
import { Button, LoadingIndicator, Select, TextInput, Tooltip, TooltipProvider } from 'frappe-ui'
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  shallowReactive,
  toRaw,
  watch,
} from 'vue'

import { toast } from '@/platform/feedback'
import { useTheme } from '@/platform/theme'
import { translate as __ } from '@/platform/translation'

import rotateCursorSvg from '../assets/rotate-cursor-white.svg?raw'
import { shapeStyle, textInk } from '../canvas/appearance'
import {
  createFollower,
  detachUnless,
  drawnLine,
  isBindable,
  remapBindings,
  routeLine,
  withBinding,
  type BindableShape,
} from '../canvas/binding'
import { useDrawingDocument } from '../canvas/drawingDocument'
import { placeLineEnd, type EndPlacement, type EndSnap } from '../canvas/end-snapping'
import {
  clampScale,
  dotInterval,
  fitViewport,
  MAX_SCALE,
  MIN_SCALE,
  nextZoomStep,
  positiveModulo,
  resizeAroundCenter,
  screenToWorld,
  worldToScreen,
  zoomAt,
  type Point,
  type Viewport,
} from '../canvas/geometry'
import {
  LABEL_PADDING,
  labelLayout,
  labelTextAlign,
  labelTextWidth,
  labelTextX,
  shapeLabel,
} from '../canvas/labels'
import {
  applyLassoSelection,
  shapesIntersectingLasso,
  type LassoOperation,
} from '../canvas/lasso-selection'
import {
  moveLine,
  rotateLineEndpoint,
  setLineCurve,
  type LineHandle,
} from '../canvas/line-interactions'
import { paletteColor } from '../canvas/palette'
import { createPeerEdits } from '../canvas/peerEdits'
import {
  containsPoint,
  moveRectangle,
  rectangleCenter,
  rectangleCorners,
  resizeFromCorner,
  resizeFromEdge,
  rotatePoint,
  rotateRectangle,
  setCornerRadius,
  type Corner,
  type Edge,
} from '../canvas/rectangle-interactions'
import {
  closedLoop,
  copyFreeDraw,
  createId,
  diamondFromPoints,
  diamondPath,
  ellipseFromPoints,
  freeDrawPath,
  isSameValue,
  lineControlPoint,
  lineFromPoints,
  linePath,
  linePointAt,
  LOOP_CLOSE_DISTANCE,
  moveFreeDraw,
  rectangleFromPoints,
  type FreeDrawShape,
  type ImageShape,
  type LineBinding,
  type LineShape,
  type RectangleShape,
  type TextAlign,
  type TextFontFamily,
  type TextShape,
} from '../canvas/scene'
import {
  bounds,
  isDiamond,
  isEllipse,
  isFreeDraw,
  isImage,
  isLine,
  isText,
  pointBounds,
  readableScene,
  shapeBounds,
  transformShape,
  type Shape,
} from '../canvas/selection'
import {
  alignmentGuidesAt,
  boundsFrom,
  snapMove,
  snapNewShape,
  snapPoint,
  snapReferences,
  snapResize,
  unionSnapBounds,
  visualBounds,
  type AlignmentGuide,
  type Bounds,
  type SpacingMarker,
} from '../canvas/snapping'
import { layoutText, TEXT_FONT_FAMILIES, TEXT_LINE_HEIGHT } from '../canvas/text-layout'
import type { DrawingTool } from '../canvas/tools'
import type { PeerDraft, PeerEditDraft } from '../collab/presence'
import ArrowShape from './ArrowShape.vue'
import CanvasMinimap from './CanvasMinimap.vue'
import CanvasShapes from './CanvasShapes.vue'
import LaserTrail from './LaserTrail.vue'
import PeerPointers from './PeerPointers.vue'
import ShapeColorPicker from './ShapeColorPicker.vue'
import SnapGuides from './SnapGuides.vue'

type PointerSample = Point & { pointerType: string }
type TextStylePatch = Partial<
  Pick<
    TextShape,
    | 'fill'
    | 'backgroundColor'
    | 'fontFamily'
    | 'fontWeight'
    | 'fontStyle'
    | 'textDecoration'
    | 'textAlign'
    | 'opacity'
    | 'fontSize'
  >
>
type ObjectColor = { label: string; border: string; fill: string }
type SolidColor = { label: string; color: string }

const objectColors: ObjectColor[] = [
  { label: __('Blue'), border: '#0070cc', fill: '#e6f4ff' },
  { label: __('Green'), border: '#278f5e', fill: '#e4faeb' },
  { label: __('Red'), border: '#b52a2a', fill: '#ffe7e7' },
]
const solidColors: SolidColor[] = objectColors.map(({ label, border: color }) => ({ label, color }))
const fontOptions = [
  { label: __('Shantell'), value: 'shantell' },
  { label: __('Inter'), value: 'inter' },
  { label: __('Georgia'), value: 'georgia' },
  { label: __('Monospace'), value: 'mono' },
] satisfies { label: string; value: TextFontFamily }[]
const fontSizeOptions = [12, 14, 16, 18, 20, 24, 32, 48].map((value) => ({
  label: __('{0}', [value]),
  value,
}))
const MAX_FONT_SIZE = 999
function normalizeFontSize(fontSize: number) {
  return Number.isFinite(fontSize) ? Math.min(MAX_FONT_SIZE, Math.max(1, Math.round(fontSize))) : 16
}
const textAlignOptions = [
  { value: 'left', label: __('Align left'), icon: 'lucide-align-left' },
  { value: 'center', label: __('Align center'), icon: 'lucide-align-center' },
  { value: 'right', label: __('Align right'), icon: 'lucide-align-right' },
  { value: 'justify', label: __('Justify'), icon: 'lucide-align-justify' },
] satisfies { value: TextAlign; label: string; icon: string }[]

const props = defineProps<{ activeTool: DrawingTool | null; phone?: boolean }>()
const { resolvedMode } = useTheme()
function displayColor(color?: string, usage: 'ink' | 'fill' = 'ink') {
  return paletteColor(color, resolvedMode.value === 'dark', usage)
}
const drawing = useDrawingDocument()
const { loading: drawingLoading, editable, canUndo, canRedo, peers, followedView } = drawing
const emit = defineEmits<{
  cancelTool: []
  rectangleCreated: []
  diamondCreated: []
  ellipseCreated: []
  lineCreated: []
}>()

const root = ref<HTMLElement>()
const fileInput = ref<HTMLInputElement>()
const laserTrail = ref<InstanceType<typeof LaserTrail>>()
const eraserTrail = ref<InstanceType<typeof LaserTrail>>()
let laserPointerId: number | undefined
let laserSent: Point | undefined
let cancellingGesture = false
let shiftClickShape: Shape | undefined
let duplicateOnDrag = false
let cycleClickPoint: Point | undefined
let cycleClickShape: Shape | undefined
const size = reactive<Point>({ x: 0, y: 0 })
const viewport = reactive<Viewport>({ translationX: 0, translationY: 0, scale: 1 })
const pointers = new Map<number, PointerSample>()
const isPanning = ref(false)
const isSpacePressed = ref(false)
const isShiftPressed = ref(false)
const awaitingTouchRelease = ref(false)
const liveMessage = ref('Zoom 100%')
const linkHover = ref<{ link: string; point: Point }>()
const rectangles = ref<(RectangleShape | TextShape | ImageShape | FreeDrawShape)[]>([])
const lines = ref<LineShape[]>([])
const pendingRectangle = ref<RectangleShape>()
const pendingLine = ref<LineShape>()
const pendingText = ref<RectangleShape>()
const pendingDraw = ref<FreeDrawShape>()
const gestureEdit = ref<PeerEditDraft>()
const erasedShapeIds = ref<string[]>([])
const drawStyle = reactive<
  Pick<RectangleShape, 'stroke'> &
    Required<Pick<RectangleShape, 'fill' | 'strokeWidth' | 'strokeStyle' | 'opacity'>>
>({
  fill: 'none',
  strokeWidth: 3,
  strokeStyle: 'solid',
  opacity: 1,
})
const croppingImageId = ref<string>()
const cropFrame = ref<RectangleShape>()
const textEditor = ref<TextEditor>()
let textDraftId = createId('text')
const propertyToolbarInteracting = ref(false)
const propertyPopupOpen = ref<'color' | 'font' | 'size'>()
const propertyFontSizeEditing = ref(false)
const propertyFontSizeDraft = ref('')
const propertyFontSizeInput = ref<{ inputElement: HTMLInputElement | null }>()
const textArea = ref<HTMLTextAreaElement>()
const selectedLabelId = ref<string>()
const selectedShapeIds = ref<string[]>([])
const multiSelectionFrame = ref<RectangleShape>()
const hoveredSelectionHandle = ref<SelectionHandle>()
const isRotating = ref(false)
const isCurving = ref(false)
const isMoveReady = ref(false)
const isHoveringSelectedShape = ref(false)
const alignmentGuides = ref<AlignmentGuide[]>([])
const bindHighlights = ref<BindableShape[]>([])
const endSnap = ref<EndSnap>()
const follower = createFollower()
const spacingMarkers = ref<SpacingMarker[]>([])
const latestGesturePoint = ref<Point>()

let resizeObserver: ResizeObserver | undefined
let singlePointerStart: { point: Point; viewport: Viewport } | undefined
let lastTap: { point: Point; time: number } | undefined
let pinchStart: { distance: number; centroid: Point; viewport: Viewport } | undefined
let announceTimer: number | undefined
let viewportFrame: number | undefined
let pendingViewport: Viewport | undefined
let pendingZoomAnnouncement = false
let clipboard: SceneSnapshot | undefined
let imageInsertPoint: Point | undefined
let lastSelectPointerDown: { time: number; point: Point } | undefined
let lastFontSizeTouch = 0
const modifiers = reactive({ alt: false, bypass: false })
const marquee = ref<RectangleShape>()
let marqueeGesture: { pointerId: number; start: Point; previous: string[] } | undefined
const lassoOutline = ref<Point[]>([])
let lassoGesture: { pointerId: number; points: Point[]; operation: LassoOperation } | undefined
const enteredGroup = ref<string>()
const armedTextStyle = reactive<
  Pick<
    TextShape,
    | 'fill'
    | 'backgroundColor'
    | 'fontFamily'
    | 'fontSize'
    | 'fontWeight'
    | 'fontStyle'
    | 'textDecoration'
    | 'textAlign'
  >
>({
  backgroundColor: undefined,
  fontFamily: 'shantell',
  fontSize: 16,
  fontWeight: 400,
  fontStyle: 'normal',
  textDecoration: 'none',
  textAlign: 'left',
})
const allShapes = computed(() =>
  [...lines.value, ...rectangles.value].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
)
const peerEdits = createPeerEdits()
const peerEditTick = ref(0)
let peerEditTimer: ReturnType<typeof setTimeout> | undefined
function hearPeerEdits() {
  if (peerEdits.hear(peers.value, allShapes.value, Date.now())) peerEditTick.value++
  clearTimeout(peerEditTimer)
  const expiry = peerEdits.nextExpiry()
  peerEditTimer =
    expiry === undefined ? undefined : setTimeout(hearPeerEdits, Math.max(0, expiry - Date.now()))
}
watch(peers, hearPeerEdits)
const peerEditedShapes = computed(() => {
  void peerEditTick.value
  return peerEdits.shown(allShapes.value)
})
const shownShapes = computed(() => {
  const edited = peerEditedShapes.value
  return edited.size
    ? allShapes.value.map((shape) => edited.get(shape.id) ?? shape)
    : allShapes.value
})
const shownById = shallowReactive(new Map<string, Shape>())
watch(
  shownShapes,
  (shapes) => {
    const known = toRaw(shownById)
    const ids = new Set<string>()
    for (const shape of shapes) {
      ids.add(shape.id)
      const raw = toRaw(shape)
      if (known.get(shape.id) !== raw) shownById.set(shape.id, raw)
    }
    for (const id of known.keys()) if (!ids.has(id)) shownById.delete(id)
  },
  { immediate: true, flush: 'sync' },
)
function shownShapeOf(id: string): BindableShape | undefined {
  const shape = shownById.get(id)
  return shape && isBindable(shape) ? shape : undefined
}
const DRAWN_MARGIN = 0.5
const drawnShapes = computed<readonly { shape: Shape; index: number }[]>((previous) => {
  const shapes = shownShapes.value
  const drawn =
    size.x <= 0 || size.y <= 0
      ? shapes.map((shape, index) => ({ shape, index }))
      : visibleShapes(shapes)
  return previous?.length === drawn.length &&
    drawn.every(
      (entry, i) => entry.shape === previous[i]?.shape && entry.index === previous[i]?.index,
    )
    ? previous
    : drawn
})
function visibleShapes(shapes: Shape[]) {
  const margin = Math.max(size.x, size.y) * DRAWN_MARGIN
  const topLeft = screenToWorld({ x: -margin, y: -margin }, viewport)
  const bottomRight = screenToWorld({ x: size.x + margin, y: size.y + margin }, viewport)
  const drawn: { shape: Shape; index: number }[] = []
  shapes.forEach((shape, index) => {
    const box = shapeBounds(shape)
    if (
      !box ||
      (box.x <= bottomRight.x &&
        box.x + box.width >= topLeft.x &&
        box.y <= bottomRight.y &&
        box.y + box.height >= topLeft.y)
    )
      drawn.push({ shape, index })
  })
  return drawn
}
const selectedIdSet = computed(() => new Set(selectedShapeIds.value))
const erasedIdSet = computed(() => new Set(erasedShapeIds.value))
const selectedShapes = computed(() =>
  allShapes.value.filter((s) => selectedShapeIds.value.includes(s.id)),
)
const selectedTextShapes = computed(() =>
  selectedShapes.value.every(isText) ? selectedShapes.value : [],
)
const selectedLabel = computed(() => {
  if (selectedShapeIds.value.length !== 1 || selectedLabelId.value !== selectedShapeIds.value[0])
    return undefined
  const shape = rectangles.value.find((shape) => shape.id === selectedLabelId.value)
  return shape && !isText(shape) && !isImage(shape) && !isFreeDraw(shape) && shape.label
    ? shape
    : undefined
})
const textPropertyControlsEnabled = computed(
  () =>
    props.activeTool !== 'draw' &&
    (Boolean(textEditor.value) ||
      selectedTextShapes.value.length > 0 ||
      Boolean(selectedLabel.value) ||
      (!selectedShapes.value.length && props.activeTool === 'text')),
)
const usesSolidColorPalette = computed(
  () =>
    props.activeTool === 'draw' ||
    selectedShapes.value.some((shape) => isLine(shape) || isFreeDraw(shape) || isText(shape)) ||
    Boolean(selectedLabel.value) ||
    (!selectedShapes.value.length && textPropertyControlsEnabled.value),
)
const propertyColorKind = computed<'shape' | 'text' | 'draw' | 'arrow' | 'line'>(() => {
  if (props.activeTool === 'draw') return 'draw'
  const shape = selectedShapes.value.at(-1)
  if (!shape || isText(shape) || shape === selectedLabel.value) return 'text'
  if (isLine(shape)) return shape.kind
  return 'shape'
})
const propertyColorTarget = computed<'border' | 'fill'>(() =>
  props.activeTool === 'draw'
    ? 'fill'
    : selectedShapes.value.some((shape) => isLine(shape) || isFreeDraw(shape))
      ? 'border'
      : 'fill',
)
const activePropertyColor = computed(() => {
  if (props.activeTool === 'draw') return drawStyle.fill
  const shape = selectedShapes.value.at(-1)
  return shape
    ? isLine(shape) || isFreeDraw(shape)
      ? isLine(shape) && shape.kind === 'arrow'
        ? (shape.arrowHeadFill ?? shape.stroke)
        : shape.stroke
      : shape === selectedLabel.value
        ? shape.labelFill
        : shape.fill
    : (textEditor.value?.fill ?? armedTextStyle.fill)
})
const activePropertyBorderColor = computed(() => {
  if (props.activeTool === 'draw') return drawStyle.stroke
  const text = selectedTextShapes.value.at(-1)
  if (text) return text.backgroundColor
  if (textEditor.value?.kind === 'text') return textEditor.value.backgroundColor
  if (selectedLabel.value) return selectedLabel.value.fill ?? '#e6f4ff'
  if (!selectedShapes.value.length && textPropertyControlsEnabled.value)
    return armedTextStyle.backgroundColor
  return selectedShapes.value.at(-1)?.stroke
})
const activePropertyStrokeWidth = computed(() =>
  props.activeTool === 'draw'
    ? drawStyle.strokeWidth
    : (selectedShapes.value.at(-1)?.strokeWidth ?? 2),
)
const activePropertyStrokeStyle = computed(() =>
  props.activeTool === 'draw'
    ? drawStyle.strokeStyle
    : (selectedShapes.value.at(-1)?.strokeStyle ?? 'solid'),
)
const propertyToolbarVisible = computed(
  () =>
    editable.value &&
    props.activeTool !== 'eraser' &&
    Boolean(
      props.activeTool === 'draw' ||
      selectedShapes.value.length ||
      textPropertyControlsEnabled.value,
    ),
)
watch(propertyToolbarVisible, (visible) => {
  if (!visible) propertyPopupOpen.value = undefined
})
const propertyTextStyle = computed(() => {
  const editor = textEditor.value
  const text = selectedTextShapes.value.at(-1)
  return {
    fontFamily:
      editor?.fontFamily ??
      text?.fontFamily ??
      selectedLabel.value?.labelFontFamily ??
      armedTextStyle.fontFamily ??
      'shantell',
    fontSize:
      editor?.fontSize ??
      text?.fontSize ??
      selectedLabel.value?.labelFontSize ??
      armedTextStyle.fontSize ??
      16,
    fontWeight:
      editor?.fontWeight ??
      text?.fontWeight ??
      selectedLabel.value?.labelFontWeight ??
      armedTextStyle.fontWeight ??
      400,
    fontStyle:
      editor?.fontStyle ??
      text?.fontStyle ??
      selectedLabel.value?.labelFontStyle ??
      armedTextStyle.fontStyle ??
      'normal',
    textDecoration:
      editor?.textDecoration ??
      text?.textDecoration ??
      selectedLabel.value?.labelTextDecoration ??
      armedTextStyle.textDecoration ??
      'none',
    textAlign:
      editor?.textAlign ??
      text?.textAlign ??
      selectedLabel.value?.labelTextAlign ??
      armedTextStyle.textAlign ??
      'center',
  }
})
const propertyFontSize = computed(() => normalizeFontSize(propertyTextStyle.value.fontSize))
const propertyFontSizeOptions = computed(() => {
  const fontSize = propertyFontSize.value
  return fontSizeOptions.some((option) => option.value === fontSize)
    ? fontSizeOptions
    : [...fontSizeOptions, { label: String(fontSize), value: fontSize }]
})
const propertyTextAlignOption = computed(
  () =>
    textAlignOptions.find((option) => option.value === propertyTextStyle.value.textAlign) ??
    textAlignOptions[0]!,
)
const layerActions = computed(() => ({
  front: Boolean(reorderedSelectedShapes('front')),
  forward: Boolean(reorderedSelectedShapes('forward')),
  backward: Boolean(reorderedSelectedShapes('backward')),
  back: Boolean(reorderedSelectedShapes('back')),
}))
const selectionCount = computed(() => selectedShapes.value.length)
const combinedBounds = computed(() => bounds(selectedShapes.value))
let creationLast: Point | undefined
let rectangleGesture: { pointerId: number; start: Point } | undefined
let lineGesture:
  { pointerId: number; start: Point; last: Point; startBinding?: LineBinding } | undefined
let drawPointerId: number | undefined
let eraserPointerId: number | undefined
let eraserLastPoint: Point | undefined
let eraseOriginal: SceneSnapshot | undefined
let textGesture: { pointerId: number; start: Point; end?: Point } | undefined
let cropGesture: { pointerId: number; start: Point } | undefined
type SceneSnapshot = {
  rectangles: (RectangleShape | TextShape | ImageShape | FreeDrawShape)[]
  lines: LineShape[]
}
type TextEditor = {
  kind: 'text' | 'label'
  text: string
  shapeId?: string
  x: number
  y: number
  width: number
  height: number
  fontSize: number
  wrap: boolean
  fill?: string
  backgroundColor?: string
  fontFamily?: TextShape['fontFamily']
  fontWeight?: TextShape['fontWeight']
  fontStyle?: TextShape['fontStyle']
  textDecoration?: TextShape['textDecoration']
  textAlign?: TextShape['textAlign']
  original?: TextShape | RectangleShape
}
type ResizeHandle = Corner | Edge
type CurveHandle = `curve-${Corner}`
type RotationHandle = 'rotate' | `rotate-${Corner}`
type SelectionHandle = ResizeHandle | CurveHandle | 'line-curve' | RotationHandle
const HANDLE_HIT_RADIUS = 14
const ROTATION_HANDLE_OFFSET = 24
const ROTATION_HIT_RADIUS = 10
const ROTATION_CURSOR_ANGLES: Record<Corner, number> = {
  northwest: -90,
  northeast: 0,
  southeast: 90,
  southwest: 180,
}
const LINE_HIT_RADIUS = 10
const TEXT_DRAG_THRESHOLD = 6
const AUTO_PAN_EDGE = 48
const AUTO_PAN_SPEED = 12
const TAP_SLOP = 10
const DOUBLE_TAP_SLOP = 30
const DOUBLE_TAP_MS = 350
const MIN_LABEL_FONT_SIZE = 12
const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])

let selectionGesture:
  | {
      pointerId: number
      kind: 'move' | 'resize' | 'curve' | 'rotate'
      start: Point
      original: RectangleShape
      originalScene: SceneSnapshot
      labelOriginal?: RectangleShape
      rollbackScene?: SceneSnapshot
      handle?: ResizeHandle | Corner
      handleStart?: Point
      dragStarted?: boolean
    }
  | undefined

let lineSelectionGesture:
  | {
      pointerId: number
      kind: 'move' | LineHandle
      start: Point
      original: LineShape
      originalScene: SceneSnapshot
      rollbackScene?: SceneSnapshot
    }
  | undefined

const intervalWorld = computed(() => dotInterval(viewport.scale))
const spacing = computed(() => intervalWorld.value * viewport.scale)
const patternX = computed(() => positiveModulo(viewport.translationX, spacing.value))
const patternY = computed(() => positiveModulo(viewport.translationY, spacing.value))
const zoomLabel = computed(() => `${Math.round(viewport.scale * 100)}%`)
const cursorClass = computed(() => ({
  'is-pan-ready': isSpacePressed.value && !isPanning.value,
  'is-panning': isPanning.value,
  'is-drawing-shape': [
    'rectangle',
    'diamond',
    'ellipse',
    'line',
    'arrow',
    'draw',
    'image',
  ].includes(props.activeTool ?? ''),
  'is-lasso-ready': props.activeTool === 'lasso' && !isSpacePressed.value && !isPanning.value,
  'is-erasing': props.activeTool === 'eraser',
  'is-text-ready': props.activeTool === 'text',
  'is-laser-ready': props.activeTool === 'laser' && !isSpacePressed.value && !isPanning.value,
  'is-rotation-ready': isRotateHandle(hoveredSelectionHandle.value) && !isRotating.value,
  'is-rotating': isRotating.value,
  'is-curve-ready':
    !isCurving.value &&
    (hoveredSelectionHandle.value === 'line-curve' ||
      Boolean(hoveredSelectionHandle.value && isCurveHandle(hoveredSelectionHandle.value))),
  'is-curving': isCurving.value,
  'is-move-ready': isMoveReady.value,
  'is-resize-ns': resizeCursor(hoveredSelectionHandle.value) === 'ns',
  'is-resize-ew': resizeCursor(hoveredSelectionHandle.value) === 'ew',
  'is-resize-nwse': resizeCursor(hoveredSelectionHandle.value) === 'nwse',
  'is-resize-nesw': resizeCursor(hoveredSelectionHandle.value) === 'nesw',
}))
const rotationCursorAngle = computed<number | undefined>(() => {
  const handle = hoveredSelectionHandle.value
  const rectangle = selectionFrame.value
  if (!isRotateHandle(handle) || !rectangle) return undefined
  // SAFETY: isRotateHandle restricts handle to rotate or rotate-${Corner}; stripping that prefix preserves a Corner.
  const corner = (handle === 'rotate' ? 'northeast' : handle.slice('rotate-'.length)) as Corner
  const angle = ROTATION_CURSOR_ANGLES[corner] + rectangle.rotation
  return ((angle % 360) + 360) % 360
})
const rotationCursorStyle = computed(() => {
  const angle = rotationCursorAngle.value
  if (angle === undefined) return undefined
  return {
    cursor: `url("${rotationCursorUrl(angle)}") 12 12, ${isRotating.value ? 'grabbing' : 'grab'}`,
  }
})
const selectedRectangle = computed(() =>
  rectangles.value.find((rectangle) => rectangle.id === selectedShapeIds.value.at(-1)),
)
const selectedLine = computed(() =>
  lines.value.find((line) => line.id === selectedShapeIds.value.at(-1)),
)
const croppingImage = computed(() => {
  const shape = rectangles.value.find((candidate) => candidate.id === croppingImageId.value)
  return shape && isImage(shape) ? shape : undefined
})
const hasMultipleSelection = computed(() => selectedShapeIds.value.length > 1)
const multiSelectionBounds = computed(() =>
  hasMultipleSelection.value ? (multiSelectionFrame.value ?? combinedBounds.value) : undefined,
)
const selectionFrame = computed<RectangleShape | undefined>(() => {
  if (hasMultipleSelection.value && multiSelectionFrame.value)
    return selectionOutline(multiSelectionFrame.value)
  if (selectedLabel.value) return selectionOutline(labelSelectionBounds(selectedLabel.value))
  const rectangle = hasMultipleSelection.value ? combinedBounds.value : selectedRectangle.value
  if (!rectangle) return undefined
  return selectionOutline(rectangle)
})
const selectionItemFrames = computed(() =>
  hasMultipleSelection.value
    ? selectedShapes.value
        .filter((shape): shape is RectangleShape => !isLine(shape))
        .map(selectionOutline)
    : [],
)

function selectionOutline(rectangle: RectangleShape): RectangleShape {
  const inset = 3 / viewport.scale
  return {
    ...rectangle,
    x: rectangle.x - inset,
    y: rectangle.y - inset,
    width: rectangle.width + inset * 2,
    height: rectangle.height + inset * 2,
    cornerRadius: 0,
  }
}
const selectionCorners = computed(() =>
  selectionFrame.value ? rectangleCorners(selectionFrame.value) : undefined,
)
const selectionEdges = computed(() => {
  const rectangle = selectionFrame.value
  if (!rectangle) return undefined
  const center = rectangleCenter(rectangle)
  return {
    north: rotatePoint({ x: center.x, y: rectangle.y }, center, rectangle.rotation),
    east: rotatePoint(
      { x: rectangle.x + rectangle.width, y: center.y },
      center,
      rectangle.rotation,
    ),
    south: rotatePoint(
      { x: center.x, y: rectangle.y + rectangle.height },
      center,
      rectangle.rotation,
    ),
    west: rotatePoint({ x: rectangle.x, y: center.y }, center, rectangle.rotation),
  } satisfies Record<Edge, Point>
})
const curveHandles = computed(() => {
  const rectangle = selectedRectangle.value
  if (!rectangle) return undefined
  const center = rectangleCenter(rectangle)
  const offset = Math.min(
    Math.max(rectangle.cornerRadius, 20 / viewport.scale),
    rectangle.width / 3,
    rectangle.height / 3,
  )
  return {
    northwest: rotatePoint(
      { x: rectangle.x + offset, y: rectangle.y + offset },
      center,
      rectangle.rotation,
    ),
    northeast: rotatePoint(
      { x: rectangle.x + rectangle.width - offset, y: rectangle.y + offset },
      center,
      rectangle.rotation,
    ),
    southeast: rotatePoint(
      { x: rectangle.x + rectangle.width - offset, y: rectangle.y + rectangle.height - offset },
      center,
      rectangle.rotation,
    ),
    southwest: rotatePoint(
      { x: rectangle.x + offset, y: rectangle.y + rectangle.height - offset },
      center,
      rectangle.rotation,
    ),
  } satisfies Record<Corner, Point>
})
const curveHandleRadius = computed(() => {
  const rectangle = selectedRectangle.value
  return rectangle
    ? Math.min(3 / viewport.scale, rectangle.width * 0.15, rectangle.height * 0.15)
    : 0
})
const visibleCurveHandles = computed((): Record<string, Point> | undefined => {
  const rectangle = selectedRectangle.value
  const handles = curveHandles.value
  if (!rectangle || !handles || Math.min(rectangle.width, rectangle.height) * viewport.scale >= 48)
    return handles
  return rectangle.width >= rectangle.height
    ? {
        northwest: midpoint(handles.northwest, handles.southwest),
        northeast: midpoint(handles.northeast, handles.southeast),
      }
    : {
        northwest: midpoint(handles.northwest, handles.northeast),
        southwest: midpoint(handles.southwest, handles.southeast),
      }
})
const showCurveControls = computed(() =>
  Boolean(
    !selectedLabel.value &&
    !hasMultipleSelection.value &&
    selectedRectangle.value &&
    !isEllipse(selectedRectangle.value) &&
    !isDiamond(selectedRectangle.value) &&
    !isText(selectedRectangle.value) &&
    isHoveringSelectedShape.value,
  ),
)
const rotationHandles = computed<Record<Corner, Point> | undefined>(() => {
  const corners = selectionCorners.value
  const rectangle = selectionFrame.value
  if (!corners || !rectangle) return undefined
  const center = worldToScreen(rectangleCenter(rectangle), viewport)
  return {
    northwest: rotationHandlePoint(worldToScreen(corners.northwest, viewport), center),
    northeast: rotationHandlePoint(worldToScreen(corners.northeast, viewport), center),
    southeast: rotationHandlePoint(worldToScreen(corners.southeast, viewport), center),
    southwest: rotationHandlePoint(worldToScreen(corners.southwest, viewport), center),
  }
})
const isTextSelected = computed(() =>
  Boolean(
    !hasMultipleSelection.value &&
    (selectedLabel.value || (selectedRectangle.value && isText(selectedRectangle.value))),
  ),
)
const textEditorStyle = computed(() => {
  const editor = textEditor.value
  if (!editor) return undefined
  const origin = editor.original
    ? rotatePoint(
        { x: editor.x, y: editor.y },
        rectangleCenter(editor.original),
        editor.original.rotation,
      )
    : { x: editor.x, y: editor.y }
  const point = worldToScreen(origin, viewport)
  return {
    left: `${point.x}px`,
    top: `${point.y}px`,
    width: `${editor.width}px`,
    height: `${Math.max(editor.height, editor.fontSize * TEXT_LINE_HEIGHT)}px`,
    fontSize: `${editor.fontSize}px`,
    color: textInk(
      editor.fill,
      editor.kind === 'label'
        ? rectangles.value.find((shape) => shape.id === editor.shapeId)?.fill
        : editor.backgroundColor,
      resolvedMode.value === 'dark',
    ),
    backgroundColor: displayColor(editor.backgroundColor, 'fill') ?? 'transparent',
    lineHeight: `${TEXT_LINE_HEIGHT}`,
    fontFamily: TEXT_FONT_FAMILIES[editor.fontFamily ?? 'shantell'],
    fontWeight: editor.fontWeight ?? 400,
    fontStyle: editor.fontStyle ?? 'normal',
    textDecoration: editor.textDecoration ?? 'none',
    textAlign:
      editor.kind === 'label' ? (editor.textAlign ?? 'center') : (editor.textAlign ?? 'left'),
    transform: `scale(${viewport.scale}) rotate(${editor.original?.rotation ?? 0}deg)`,
    transformOrigin: 'top left',
  }
})
function navigateFromMinimap(point: Point) {
  drawing.unfollow()
  const current = latestViewport()
  queueViewport({
    ...current,
    translationX: size.x / 2 - point.x * current.scale,
    translationY: size.y / 2 - point.y * current.scale,
  })
}

function applyViewport(next: Viewport) {
  if (![next.translationX, next.translationY, next.scale].every(Number.isFinite)) return
  Object.assign(viewport, next)
}

function queueViewport(next: Viewport, announce = false) {
  if (![next.translationX, next.translationY, next.scale].every(Number.isFinite)) {
    cancelGesture()
    return
  }

  pendingViewport = next
  pendingZoomAnnouncement ||= announce
  viewportFrame ??= window.requestAnimationFrame(flushViewport)
}

function flushViewport() {
  viewportFrame = undefined
  if (!pendingViewport) return

  applyViewport(pendingViewport)
  pendingViewport = undefined
  if (pendingZoomAnnouncement) announceZoom()
  pendingZoomAnnouncement = false
}

function copyViewport(viewport: Viewport): Viewport {
  return { ...viewport }
}

function latestViewport(): Viewport {
  return copyViewport(pendingViewport ?? viewport)
}

function center(): Point {
  return { x: size.x / 2, y: size.y / 2 }
}

function announceZoom() {
  window.clearTimeout(announceTimer)
  announceTimer = window.setTimeout(() => {
    liveMessage.value = __('Zoom {0}%', [Math.round(viewport.scale * 1000) / 10])
  }, 180)
}

function setZoom(scale: number, point = center()) {
  drawing.unfollow()
  queueViewport(zoomAt(latestViewport(), point, scale), true)
}

function stepZoom(direction: -1 | 1) {
  setZoom(nextZoomStep(latestViewport().scale, direction))
}

function resetZoom() {
  setZoom(1)
}

function copyScene(
  scene: SceneSnapshot = { rectangles: rectangles.value, lines: lines.value },
): SceneSnapshot {
  return {
    rectangles: scene.rectangles.map((shape) => {
      const rectangle = toRaw(shape)
      return isFreeDraw(rectangle) ? copyFreeDraw(rectangle) : { ...rectangle }
    }),
    lines: scene.lines.map(toRaw).map((line) => ({
      ...line,
      start: { ...line.start },
      end: { ...line.end },
      curve: typeof line.curve === 'object' && line.curve ? { ...line.curve } : line.curve,
    })),
  }
}

let nudgeRun: { key: string; timer: number } | undefined
function endNudgeRun() {
  if (nudgeRun) window.clearTimeout(nudgeRun.timer)
  nudgeRun = undefined
}

function commitScene(continueStep = false) {
  if (!continueStep) endNudgeRun()
  followBindings()
  let order = Math.max(0, ...allShapes.value.map((s) => s.order ?? 0))
  for (const shape of allShapes.value) if (shape.order === undefined) shape.order = ++order
  drawing.commit(continueStep)
  drawing.settle()
}

function keepUnchanged<T extends Shape>(next: T[], current: T[]): T[] {
  const byId = new Map(current.map((shape) => [shape.id, toRaw(shape)]))
  return next.map((shape) => {
    const kept = byId.get(shape.id)
    return kept && isSameValue(kept, shape) ? kept : shape
  })
}

function replaceScene(scene: SceneSnapshot) {
  const replaced = copyScene(scene)
  rectangles.value = keepUnchanged(replaced.rectangles, rectangles.value)
  lines.value = keepUnchanged(replaced.lines, lines.value)
  follower.reset(rectangles.value)
}

function followBindings() {
  const followed = follower.follow(lines.value, rectangles.value)
  if (followed) lines.value = followed
}

watch(rectangles, followBindings, { deep: 1, flush: 'pre' })

function bindableById(id: string): BindableShape | undefined {
  const shape = rectangles.value.find((candidate) => candidate.id === id)
  return shape && isBindable(shape) ? shape : undefined
}

function showScene(scene: SceneSnapshot) {
  replaceScene(scene)
  const available = new Set(allShapes.value.map((s) => s.id))
  if (selectedShapeIds.value.some((id) => !available.has(id)))
    setSelection(selectedShapeIds.value.filter((id) => available.has(id)))
  multiSelectionFrame.value = hasMultipleSelection.value
    ? bounds(allShapes.value.filter((shape) => selectedShapeIds.value.includes(shape.id)))
    : undefined
  hoveredSelectionHandle.value = undefined
  isHoveringSelectedShape.value = false
  isMoveReady.value = false
  clearSnapFeedback()
}

function undoScene() {
  endNudgeRun()
  cancelGesture()
  drawing.undo()
}

function redoScene() {
  endNudgeRun()
  cancelGesture()
  drawing.redo()
}

function deleteSelectedShape(): boolean {
  if (selectedLabel.value) {
    updateLabel(selectedLabel.value.id, undefined)
    return true
  }
  return deleteShapes([...selectedShapeIds.value])
}

function deleteShapes(ids: string[]): boolean {
  if (!ids.length) return false
  rectangles.value = rectangles.value.filter((shape) => !ids.includes(shape.id))
  lines.value = lines.value.filter((shape) => !ids.includes(shape.id))
  setSelection(selectedShapeIds.value.filter((id) => !ids.includes(id)))
  commitScene()
  return true
}

function clearSelection() {
  setSelection([])
}

function selectShape(shape: RectangleShape | LineShape, append = false): boolean {
  const ids =
    shape.groupId && shape.groupId !== enteredGroup.value
      ? allShapes.value
          .filter((candidate) => candidate.groupId === shape.groupId)
          .map((candidate) => candidate.id)
      : [shape.id]
  const wasSelected = ids.every((id) => selectedShapeIds.value.includes(id))
  setSelection(
    append
      ? wasSelected
        ? selectedShapeIds.value.filter((id) => !ids.includes(id))
        : [...new Set([...selectedShapeIds.value, ...ids])]
      : ids,
  )
  return !(append && wasSelected)
}

function selectLabel(shape: RectangleShape) {
  setSelection([shape.id])
  selectedLabelId.value = shape.id
  liveMessage.value = __('Text selected')
}

function groupSelectedShapes(): boolean {
  if (selectedShapeIds.value.length < 2) return false
  const groupId = createId('group')
  rectangles.value = rectangles.value.map((shape) =>
    selectedShapeIds.value.includes(shape.id) ? { ...shape, groupId } : shape,
  )
  lines.value = lines.value.map((shape) =>
    selectedShapeIds.value.includes(shape.id) ? { ...shape, groupId } : shape,
  )
  commitScene()
  return true
}

function setSelection(ids: string[]) {
  const available = new Set(allShapes.value.map((shape) => shape.id))
  const selected = [...new Set(ids)].filter((id) => available.has(id))
  selectedLabelId.value = undefined
  selectedShapeIds.value = selected
  multiSelectionFrame.value =
    selected.length > 1
      ? bounds(allShapes.value.filter((shape) => selected.includes(shape.id)))
      : undefined
  liveMessage.value = __('{0} objects selected', [selected.length])
}

function selectionScene(): SceneSnapshot {
  return copyScene({
    rectangles: rectangles.value.filter((s) => selectedShapeIds.value.includes(s.id)),
    lines: lines.value.filter((s) => selectedShapeIds.value.includes(s.id)),
  })
}
function copySelectedShape(): boolean {
  if (!selectedShapeIds.value.length) return false
  clipboard = selectionScene()
  return true
}
function insertScene(scene: SceneSnapshot, offset = 10, commit = true) {
  const groups = new Map<string, string>()
  let order = Math.max(0, ...allShapes.value.map((shape) => shape.order ?? 0))
  const ids = new Map(
    [...scene.lines, ...scene.rectangles].map((shape) => [
      shape.id,
      createId(isLine(shape) ? 'line' : 'rectangle'),
    ]),
  )
  const clone = (shape: Shape): Shape => {
    const groupId = shape.groupId ? (groups.get(shape.groupId) ?? createId('group')) : undefined
    if (shape.groupId && groupId) groups.set(shape.groupId, groupId)
    const delta = { x: offset, y: offset }
    const id = ids.get(shape.id)!
    if (isLine(shape))
      return { ...remapBindings(moveLine(shape, delta), ids), id, order: ++order, groupId }
    const moved = isFreeDraw(shape) ? moveFreeDraw(shape, delta) : moveRectangle(shape, delta)
    return { ...moved, id, order: ++order, groupId }
  }
  const shapes = [...scene.lines, ...scene.rectangles]
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map(clone)
  lines.value.push(...shapes.filter(isLine))
  rectangles.value.push(...shapes.filter((s): s is RectangleShape => !isLine(s)))
  setSelection(shapes.map((s) => s.id))
  if (commit) commitScene()
}
async function pasteScene(scene: SceneSnapshot) {
  const sources = scene.rectangles.flatMap((shape) => (isImage(shape) ? [shape.src] : []))
  if (sources.length) {
    const adopted = await drawing.adoptPictures(sources)
    if (!editable.value) return
    for (const shape of scene.rectangles) {
      if (isImage(shape)) shape.src = adopted.get(shape.src) ?? shape.src
    }
    if (sources.some((source) => !adopted.has(source)))
      toast.warning(
        __('Some pictures could not be copied into this drawing, so others may not see them.'),
      )
  }
  insertScene(scene)
}
function duplicateSelection(offset = 10, commit = true) {
  if (selectedShapeIds.value.length) insertScene(selectionScene(), offset, commit)
}
function readImage(file: File): Promise<{ src: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(__('Could not read image.')))
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : ''
      const image = new Image()
      image.onerror = () => reject(new Error(__('Could not decode image.')))
      image.onload = () => resolve({ src, width: image.naturalWidth, height: image.naturalHeight })
      image.src = src
    }
    reader.readAsDataURL(file)
  })
}
function imageDimensions(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight })
    image.onerror = () => reject(new Error(__('Could not decode image.')))
    image.src = src
  })
}
function sourceCrop(image: ImageShape) {
  return image.crop ?? { x: 0, y: 0, width: image.naturalWidth!, height: image.naturalHeight! }
}
function cropSourceBounds(image: ImageShape) {
  const crop = sourceCrop(image)
  return {
    x: image.x - (crop.x / crop.width) * image.width,
    y: image.y - (crop.y / crop.height) * image.height,
    width: (image.width / crop.width) * image.naturalWidth!,
    height: (image.height / crop.height) * image.naturalHeight!,
  }
}
function cropPoint(image: ImageShape, point: Point): Point {
  const local = rotatePoint(
    screenToWorld(point, latestViewport()),
    rectangleCenter(image),
    -image.rotation,
  )
  const bounds = cropSourceBounds(image)
  return {
    x: Math.max(bounds.x, Math.min(bounds.x + bounds.width, local.x)),
    y: Math.max(bounds.y, Math.min(bounds.y + bounds.height, local.y)),
  }
}
async function beginCrop() {
  let image =
    selectedShapes.value.length === 1 && isImage(selectedShapes.value[0]!)
      ? selectedShapes.value[0]
      : undefined
  if (!image) return
  if (!image.naturalWidth || !image.naturalHeight) {
    try {
      const dimensions = await imageDimensions(drawing.pictureUrl(image.src))
      image = { ...image, naturalWidth: dimensions.width, naturalHeight: dimensions.height }
      replaceRectangle(image)
    } catch {
      liveMessage.value = __('Could not prepare image for cropping.')
      return
    }
  }
  croppingImageId.value = image.id
  cropFrame.value = { ...image, id: 'crop', rotation: 0, cornerRadius: 0 }
  liveMessage.value = __('Drag over the image to keep an area. Press Escape to cancel.')
}
function beginCropSelection(event: PointerEvent, point: Point): boolean {
  const image = croppingImage.value
  if (!image) return false
  const start = cropPoint(image, point)
  const bounds = cropSourceBounds(image)
  if (
    start.x <= bounds.x ||
    start.x >= bounds.x + bounds.width ||
    start.y <= bounds.y ||
    start.y >= bounds.y + bounds.height
  ) {
    cancelCrop()
    return true
  }
  cropGesture = { pointerId: event.pointerId, start }
  cropFrame.value = rectangleFromPoints(start, start, 'crop')
  root.value?.setPointerCapture(event.pointerId)
  event.preventDefault()
  return true
}
function updateCropSelection(point: Point) {
  const image = croppingImage.value
  if (!image || !cropGesture) return
  cropFrame.value = rectangleFromPoints(cropGesture.start, cropPoint(image, point), 'crop')
}
function finishCrop(event: PointerEvent): boolean {
  const image = croppingImage.value
  const frame = cropFrame.value
  if (!image || !frame || cropGesture?.pointerId !== event.pointerId) return false
  if (frame.width * viewport.scale >= 4 && frame.height * viewport.scale >= 4) {
    const bounds = cropSourceBounds(image)
    replaceRectangle({
      ...image,
      crop: {
        x: ((frame.x - bounds.x) / bounds.width) * image.naturalWidth!,
        y: ((frame.y - bounds.y) / bounds.height) * image.naturalHeight!,
        width: (frame.width / bounds.width) * image.naturalWidth!,
        height: (frame.height / bounds.height) * image.naturalHeight!,
      },
    })
    commitScene()
  }
  cropGesture = undefined
  cropFrame.value = undefined
  croppingImageId.value = undefined
  releasePointer(event.pointerId)
  return true
}
function cancelCrop() {
  if (cropGesture) releasePointer(cropGesture.pointerId)
  cropGesture = undefined
  cropFrame.value = undefined
  croppingImageId.value = undefined
  drawing.settle()
}
function cropMaskPath(image: ImageShape, frame: RectangleShape) {
  const bounds = cropSourceBounds(image)
  return `M${bounds.x} ${bounds.y}h${bounds.width}v${bounds.height}h-${bounds.width}zM${frame.x} ${frame.y}h${frame.width}v${frame.height}h-${frame.width}z`
}
async function insertImages(files: Iterable<File>, point = center()) {
  if (!editable.value) return
  const offered = [...files]
  const imageFiles = offered.filter(
    (file) => IMAGE_TYPES.has(file.type) && file.size <= MAX_IMAGE_BYTES,
  )
  if (!imageFiles.length) {
    const message = __('Use a PNG, JPEG, GIF, or WebP image up to 10 MB.')
    liveMessage.value = message
    toast.error(message)
    return
  }
  const skipped = offered.length - imageFiles.length
  if (skipped) {
    const message =
      skipped === 1
        ? __('1 of {0} pictures was left out. Use PNG, JPEG, GIF, or WebP images up to 10 MB.', [
            offered.length,
          ])
        : __('{0} of {1} pictures were left out. Use PNG, JPEG, GIF, or WebP images up to 10 MB.', [
            skipped,
            offered.length,
          ])
    liveMessage.value = message
    toast.warning(message)
  }
  const start = screenToWorld(point, latestViewport())
  const added: ImageShape[] = []
  for (const [index, file] of imageFiles.entries()) {
    try {
      const image = await readImage(file)
      const scale = Math.min(1, 480 / Math.max(image.width, image.height))
      const width = Math.max(24, Math.round(image.width * scale))
      const height = Math.max(24, Math.round(image.height * scale))
      added.push({
        id: createId('image'),
        kind: 'image',
        src: await drawing.storePicture(file),
        naturalWidth: image.width,
        naturalHeight: image.height,
        x: start.x + index * 16,
        y: start.y + index * 16,
        width,
        height,
        rotation: 0,
        cornerRadius: 0,
        stroke: null,
      })
    } catch {
      const message = __('Could not add {0}.', [file.name])
      liveMessage.value = message
      toast.error(message)
    }
  }
  if (!added.length || !editable.value) return
  rectangles.value.push(...added)
  setSelection(added.map((image) => image.id))
  commitScene()
  liveMessage.value = __('{0} image{1} added', [added.length, added.length === 1 ? '' : 's'])
  if (props.activeTool === 'image') emit('cancelTool')
}
function openImagePicker(point = center()) {
  if (!editable.value) return
  imageInsertPoint = point
  fileInput.value?.click()
}
async function flush() {
  finishTextEditor()
  cancelGesture()
  await nextTick()
  await drawing.flush()
}
function commitNow() {
  propertyToolbarInteracting.value = false
  finishTextEditor()
  cancelGesture()
}
defineExpose({ openImagePicker, flush, commitNow, stepZoom, resetZoom, fitAll })
function onImageInput(event: Event) {
  const checkedEventTarget = event.target
  if (!(checkedEventTarget instanceof HTMLInputElement)) return

  const input = checkedEventTarget
  if (input.files) void insertImages(input.files, imageInsertPoint)
  imageInsertPoint = undefined
  input.value = ''
}
function onDragOver(event: DragEvent) {
  if (Array.from(event.dataTransfer?.types ?? []).includes('Files')) event.preventDefault()
}
function onDrop(event: DragEvent) {
  if (!editable.value) return
  const files = event.dataTransfer?.files
  if (!files?.length) return
  event.preventDefault()
  void insertImages(files, localPoint(event))
}
function onClipboard(event: ClipboardEvent) {
  if (!editable.value || !drawing.ownsKeyboard()) return
  if (drawingLoading.value || editableTarget(event.target)) return
  if (event.type === 'paste') {
    const imageFiles = [...(event.clipboardData?.items ?? [])]
      .flatMap((item) => (IMAGE_TYPES.has(item.type) ? [item.getAsFile()] : []))
      .filter((file): file is File => Boolean(file))
    if (imageFiles.length) {
      event.preventDefault()
      void insertImages(imageFiles)
      return
    }
    const text = event.clipboardData?.getData('text/plain') ?? ''
    let data: { format?: unknown; scene?: unknown } | null = null
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
    if (data?.format === 'draw') {
      try {
        const { scene, skipped } = readableScene(data.scene)
        void pasteScene(scene)
        event.preventDefault()
        if (skipped.length)
          toast.warning(
            __(
              "{0} of the copied shapes can't be read by this version of Draw, so they were left out.",
              [skipped.length],
            ),
          )
      } catch {
        liveMessage.value = __('Clipboard does not contain a valid Draw drawing.')
      }
      return
    }
    if (text.trim()) {
      event.preventDefault()
      insertPlainText(text)
    }
  } else if (copySelectedShape()) {
    event.clipboardData?.setData('text/plain', JSON.stringify({ format: 'draw', scene: clipboard }))
    event.preventDefault()
    if (event.type === 'cut' && event.clipboardData) deleteSelectedShape()
  }
}
function insertPlainText(text: string) {
  const at = screenToWorld(pointerOnScreen ?? center(), latestViewport())
  const shape = textEditorShape({
    kind: 'text',
    shapeId: createId('text'),
    text,
    x: at.x,
    y: at.y - 10,
    width: 16,
    height: 20,
    fill: armedTextStyle.fill,
    backgroundColor: armedTextStyle.backgroundColor,
    fontSize: armedTextStyle.fontSize,
    fontFamily: armedTextStyle.fontFamily,
    wrap: false,
  })
  rectangles.value.push(shape)
  setSelection([shape.id])
  commitScene()
  liveMessage.value = __('Text added')
}
function ungroupSelection() {
  for (const shape of selectedShapes.value) delete shape.groupId
  enteredGroup.value = undefined
  commitScene()
}

function cyclePropertyTextAlign() {
  if (!textPropertyControlsEnabled.value) return
  const index = textAlignOptions.findIndex(
    (option) => option.value === propertyTextStyle.value.textAlign,
  )
  updatePropertyTextStyle({
    textAlign: textAlignOptions[(index + 1) % textAlignOptions.length]!.value,
  })
}

function shiftLockedAxis(delta: Point): 'x' | 'y' | undefined {
  if (!isShiftPressed.value) return undefined
  return Math.abs(delta.x) >= Math.abs(delta.y) ? 'y' : 'x'
}

function constrainDelta(delta: Point): Point {
  const locked = shiftLockedAxis(delta)
  if (locked === 'y') return { x: delta.x, y: 0 }
  if (locked === 'x') return { x: 0, y: delta.y }
  return delta
}

function movingSnapBounds(scene: SceneSnapshot, delta: Point): Bounds | undefined {
  return unionSnapBounds(
    [...scene.rectangles, ...scene.lines].filter((shape) => selectedIdSet.value.has(shape.id)),
    delta,
  )
}

function moveSelectedShape(x: number, y: number): boolean {
  if (!selectedShapeIds.value.length) return false
  const key = selectedShapeIds.value.join(',')
  const continuing = nudgeRun?.key === key
  moveSelectedShapes(copyScene(), { x, y })
  commitScene(continuing)
  endNudgeRun()
  nudgeRun = { key, timer: window.setTimeout(endNudgeRun, 1000) }
  return true
}

function moveSelectedShapes(scene: SceneSnapshot, delta: Point) {
  const selected = selectedIdSet.value
  rectangles.value = rectangles.value.map((shape) => {
    if (!selected.has(shape.id)) return shape
    const original = scene.rectangles.find((candidate) => candidate.id === shape.id)
    if (!original) return shape
    const moved = moveRectangle(original, delta)
    return isFreeDraw(original) ? moveFreeDraw(original, delta) : moved
  })
  lines.value = lines.value.map((shape) => {
    if (!selected.has(shape.id)) return shape
    const original = scene.lines.find((candidate) => candidate.id === shape.id)
    return original
      ? reattachMovedEnds(
          detachUnless(moveLine(original, delta), (id) => selected.has(id)),
          original,
        )
      : shape
  })
}

function reattachMovedEnds(line: LineShape, original: LineShape): LineShape {
  if (modifiers.bypass) return line
  let attached = line
  for (const [kind, end] of [
    ['start', 'startBinding'],
    ['end', 'endBinding'],
  ] as const) {
    if (attached[end] || !original[end]) continue
    const placed = placeLineEnd(allShapes.value, attached[kind], latestViewport().scale, {
      excluded: [...selectedIdSet.value],
    })
    if (placed.binding) attached = withBinding(attached, end, placed.binding)
  }
  return attached === line ? line : routeLine(attached, bindableById)
}

function localPoint(event: MouseEvent | WheelEvent | DragEvent): Point {
  const bounds = root.value?.getBoundingClientRect()
  return { x: event.clientX - (bounds?.left ?? 0), y: event.clientY - (bounds?.top ?? 0) }
}

function addLassoPoint(point: Point, scale = latestViewport().scale) {
  if (!lassoGesture) return
  const previous = lassoGesture.points.at(-1)
  if (previous && distance(previous, point) * scale < 1.5) return
  lassoGesture.points.push(point)
  lassoOutline.value = [...lassoGesture.points]
}

function updateLassoOperation(event: PointerEvent) {
  if (!lassoGesture) return
  if (event.altKey) lassoGesture.operation = 'subtract'
  else if (event.shiftKey) lassoGesture.operation = 'add'
}

function beginLasso(event: PointerEvent, point: Point) {
  const worldPoint = screenToWorld(point, latestViewport())
  lassoGesture = {
    pointerId: event.pointerId,
    points: [worldPoint],
    operation: event.altKey ? 'subtract' : event.shiftKey ? 'add' : 'replace',
  }
  lassoOutline.value = [worldPoint]
  root.value?.setPointerCapture(event.pointerId)
  event.preventDefault()
}

function updateLasso(event: PointerEvent) {
  if (!lassoGesture || lassoGesture.pointerId !== event.pointerId) return
  updateLassoOperation(event)
  const point = localPoint(event)
  const sampleViewport = latestViewport()
  const samples = event.getCoalescedEvents?.()
  for (const sample of samples?.length ? samples : [event]) {
    addLassoPoint(screenToWorld(localPoint(sample), sampleViewport), sampleViewport.scale)
  }
  autoPan(point)
  const pannedViewport = latestViewport()
  if (
    pannedViewport.translationX !== sampleViewport.translationX ||
    pannedViewport.translationY !== sampleViewport.translationY
  ) {
    addLassoPoint(screenToWorld(point, pannedViewport), pannedViewport.scale)
  }
  event.preventDefault()
}

function finishLasso(event: PointerEvent): boolean {
  if (!lassoGesture || lassoGesture.pointerId !== event.pointerId) return false
  const gesture = lassoGesture
  let selectionCompleted = false
  if (event.type === 'pointerup') {
    updateLassoOperation(event)
    addLassoPoint(screenToWorld(localPoint(event), latestViewport()))
    if (
      gesture.points.length >= 3 &&
      Math.abs(polygonArea(gesture.points)) > 1 / latestViewport().scale ** 2
    ) {
      const hits = shapesIntersectingLasso(allShapes.value, gesture.points)
      const hitIds = new Set(hits.map((shape) => shape.id))
      const groups = new Set(
        hits
          .map((shape) => shape.groupId)
          .filter((id): id is string => Boolean(id && id !== enteredGroup.value)),
      )
      const selectedIds = allShapes.value
        .filter(
          (shape) => hitIds.has(shape.id) || Boolean(shape.groupId && groups.has(shape.groupId)),
        )
        .map((shape) => shape.id)
      setSelection(applyLassoSelection(selectedShapeIds.value, selectedIds, gesture.operation))
      selectionCompleted = true
    }
  }
  lassoGesture = undefined
  lassoOutline.value = []
  pointers.delete(event.pointerId)
  releasePointer(event.pointerId)
  if (selectionCompleted) {
    emit('cancelTool')
    updateSelectionHover(localPoint(event))
    if (selectedShapeIds.value.length) isMoveReady.value = true
  }
  return true
}

function cancelLasso() {
  const pointerId = lassoGesture?.pointerId
  lassoGesture = undefined
  lassoOutline.value = []
  if (pointerId !== undefined) {
    pointers.delete(pointerId)
    releasePointer(pointerId)
  }
  drawing.settle()
}

function polygonArea(points: Point[]): number {
  const origin = points[0]!
  let area = 0
  for (let index = 1; index < points.length - 1; index++) {
    const point = points[index]!
    const next = points[index + 1]!
    area += (point.x - origin.x) * (next.y - origin.y) - (next.x - origin.x) * (point.y - origin.y)
  }
  return area / 2
}

function lassoPathData(points: Point[]): string {
  const [first, ...rest] = points
  if (!first) return ''
  return `M ${first.x} ${first.y} ${rest.map((point) => `L ${point.x} ${point.y}`).join(' ')}`
}

function autoPan(point: Point) {
  const x = edgePanDelta(point.x, size.x)
  const y = edgePanDelta(point.y, size.y)
  if (x === 0 && y === 0) return
  const current = latestViewport()
  queueViewport({
    ...current,
    translationX: current.translationX + x,
    translationY: current.translationY + y,
  })
}

function edgePanDelta(value: number, maximum: number): number {
  if (value < AUTO_PAN_EDGE) return Math.min(AUTO_PAN_SPEED, AUTO_PAN_EDGE - value)
  if (value > maximum - AUTO_PAN_EDGE)
    return -Math.min(AUTO_PAN_SPEED, value - (maximum - AUTO_PAN_EDGE))
  return 0
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function noteViewerTap(event: PointerEvent, start: Point | undefined, wasPinching: boolean) {
  const point = localPoint(event)
  const isTap =
    !wasPinching &&
    event.type === 'pointerup' &&
    event.pointerType === 'touch' &&
    !!start &&
    distance(point, start) <= TAP_SLOP
  const previous = lastTap
  lastTap = isTap ? { point, time: event.timeStamp } : undefined
  if (!isTap || !previous) return
  if (
    event.timeStamp - previous.time > DOUBLE_TAP_MS ||
    distance(point, previous.point) > DOUBLE_TAP_SLOP
  )
    return
  lastTap = undefined
  fitAll()
}

function fitDrawing(announce = false): boolean {
  const box = bounds(allShapes.value)
  if (!box || size.x <= 0 || size.y <= 0) return false
  queueViewport(fitViewport(box, size), announce)
  return true
}

const shown = ref(false)

function fitAll() {
  drawing.unfollow()
  fitDrawing(true)
}

const stopFitOnOpen = watch(
  () => !drawingLoading.value && size.x > 0 && size.y > 0,
  (ready) => {
    if (!ready) return
    stopFitOnOpen()
    const box = bounds(allShapes.value)
    if (box && !followedView.value) applyViewport(fitViewport(box, size))
    shown.value = true
  },
)

const showsEmptyHint = computed(
  () =>
    shown.value &&
    editable.value &&
    !props.phone &&
    !allShapes.value.length &&
    !pendingRectangle.value &&
    !pendingLine.value &&
    !pendingText.value &&
    !pendingDraw.value &&
    !textEditor.value,
)

function centroid(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

function beginPinch() {
  const [a, b] = [...pointers.values()]
  if (!a || !b) return
  const nextDistance = distance(a, b)
  if (nextDistance <= 0) return
  laserPointerId = undefined
  laserTrail.value?.clear()
  drawing.laser(null)
  singlePointerStart = undefined
  isPanning.value = true
  pinchStart = {
    distance: nextDistance,
    centroid: centroid(a, b),
    viewport: latestViewport(),
  }
}

function startTextEditor(editor: TextEditor) {
  textDraftId = createId('text')
  clearSelection()
  hoveredSelectionHandle.value = undefined
  isMoveReady.value = false
  textEditor.value = editor
  nextTick(() => {
    textArea.value?.focus({ preventScroll: true })
    if (editor.shapeId && textArea.value) {
      if (editor.kind === 'text') textArea.value.select()
      else textArea.value.setSelectionRange(editor.text.length, editor.text.length)
      textArea.value.scrollLeft = 0
      textArea.value.scrollTop = 0
    }
  })
}

function beginText(event: PointerEvent, point: Point) {
  if (textGesture) return
  const start = screenToWorld(point, latestViewport())
  const hit = [...rectangles.value].reverse().find((shape) => containsPoint(shape, start))
  if (hit) {
    if (isImage(hit)) {
      selectShape(hit)
      emit('cancelTool')
      event.preventDefault()
      return
    }
    if (isText(hit)) editText(hit)
    else editLabel(hit)
    emit('cancelTool')
    event.preventDefault()
    return
  }
  clearSelection()
  modifiers.bypass = event.ctrlKey || event.metaKey
  textGesture = { pointerId: event.pointerId, start }
  root.value?.setPointerCapture(event.pointerId)
  event.preventDefault()
}

function updateText(event: PointerEvent) {
  if (!textGesture) return
  const end = screenToWorld(localPoint(event), latestViewport())
  textGesture.end = end
  if (distance(textGesture.start, end) * latestViewport().scale < 4) {
    pendingText.value = undefined
    clearShapeSnapFeedback()
    return
  }
  const references = modifiers.bypass ? [] : snapTargets([])
  const anchor = references.length
    ? snapPoint(textGesture.start, references, viewport.scale).point
    : textGesture.start
  const snapped = references.length
    ? snapNewShape(anchor, end, references, viewport.scale, {
        square: false,
        fromCenter: false,
        shape: rectangleFromPoints(anchor, anchor, 'pending-text'),
      })
    : { start: anchor, end }
  const draft = rectangleFromPoints(snapped.start, snapped.end, 'pending-text')
  pendingText.value = { ...draft, width: Math.max(24, draft.width), height: 20 }
  alignmentGuides.value = references.length
    ? alignmentGuidesAt(visualBounds(pendingText.value), references)
    : []
  spacingMarkers.value = []
}

function finishText(event: PointerEvent) {
  if (!textGesture || textGesture.pointerId !== event.pointerId) return false
  const start = textGesture.start
  if (event.type === 'pointerup') updateText(event)
  const end = textGesture.end ?? start
  const dragged = distance(start, end) * latestViewport().scale >= 4
  const draft = pendingText.value
  startTextEditor({
    kind: 'text',
    text: '',
    x: dragged ? (draft?.x ?? start.x) : start.x,
    y: dragged ? (draft?.y ?? start.y) : start.y - 10,
    width: dragged ? Math.max(24, draft?.width ?? Math.abs(end.x - start.x)) : 16,
    height: 20,
    fill: armedTextStyle.fill,
    backgroundColor: armedTextStyle.backgroundColor,
    fontSize: armedTextStyle.fontSize,
    fontFamily: armedTextStyle.fontFamily,
    wrap: dragged,
  })
  pendingText.value = undefined
  textGesture = undefined
  clearSnapFeedback()
  releasePointer(event.pointerId)
  emit('cancelTool')
  return true
}

function editText(shape: TextShape) {
  startTextEditor({
    kind: 'text',
    shapeId: shape.id,
    text: shape.text,
    x: shape.x,
    y: shape.y,
    width: shape.width,
    height: shape.height,
    fill: shape.fill,
    backgroundColor: shape.backgroundColor,
    fontSize: shape.fontSize,
    wrap: shape.wrap,
    fontFamily: shape.fontFamily,
    fontWeight: shape.fontWeight,
    fontStyle: shape.fontStyle,
    textDecoration: shape.textDecoration,
    textAlign: shape.textAlign,
    original: { ...shape },
  })
}

function editLabel(shape: RectangleShape) {
  const fitted = fitLabel(
    shape,
    shape.label ?? '',
    shape.labelFontSize ?? 16,
    shape.labelFontFamily ?? 'shantell',
  )
  startTextEditor({
    kind: 'label',
    shapeId: shape.id,
    text: shape.label ?? '',
    x: labelTextX(fitted.shape),
    y: fitted.shape.y + (fitted.shape.height - fitted.layout.height) / 2,
    width: labelTextWidth(fitted.shape),
    height: fitted.layout.height,
    fill: shape.labelFill,
    fontSize: shape.labelFontSize ?? 16,
    fontFamily: shape.labelFontFamily ?? 'shantell',
    fontWeight: shape.labelFontWeight,
    fontStyle: shape.labelFontStyle,
    textDecoration: shape.labelTextDecoration,
    textAlign: shape.labelTextAlign ?? 'center',
    wrap: true,
    original: { ...shape },
  })
}

function updateTextEditor(event: Event) {
  const checkedEventTarget = event.target
  if (!(checkedEventTarget instanceof HTMLTextAreaElement)) return

  const editor = textEditor.value
  const input = checkedEventTarget
  if (!editor) return
  editor.text = input.value
  if (editor.kind === 'label' && editor.shapeId) {
    const shape = rectangles.value.find((candidate) => candidate.id === editor.shapeId)
    if (!shape || isText(shape)) return
    const fitted = fitLabel(shape, editor.text, editor.fontSize, editor.fontFamily, editor)
    replaceRectangle({
      ...fitted.shape,
      label: editor.text || undefined,
      labelFontSize: editor.fontSize,
      labelFontFamily: editor.fontFamily,
      labelFill: editor.fill,
      labelFontWeight: editor.fontWeight,
      labelFontStyle: editor.fontStyle,
      labelTextDecoration: editor.textDecoration,
      labelTextAlign: editor.textAlign,
    })
    editor.x = labelTextX(fitted.shape)
    editor.y = fitted.shape.y + (fitted.shape.height - fitted.layout.height) / 2
    editor.width = labelTextWidth(fitted.shape)
    editor.height = fitted.layout.height
    return
  }
  const layout = layoutText(editor.text, editor.width, editor.fontSize, editor.wrap, editor)
  editor.width = editor.wrap ? editor.width : layout.width
  editor.height = layout.height
}

function updatePropertyTextStyle(patch: TextStylePatch) {
  if (!textPropertyControlsEnabled.value) return
  const editor = textEditor.value
  if (!editor) {
    if (selectedTextShapes.value.length) {
      updateSelectedTextStyle(patch)
      return
    }
    if (selectedLabel.value) {
      const shape = selectedLabel.value
      rectangles.value = rectangles.value.map((candidate) => {
        if (candidate.id !== shape.id) return candidate
        const styled: typeof candidate = { ...candidate }
        if ('backgroundColor' in patch) styled.fill = patch.backgroundColor
        if ('fill' in patch) styled.labelFill = patch.fill
        if (patch.fontFamily !== undefined) styled.labelFontFamily = patch.fontFamily
        if (patch.fontSize !== undefined) styled.labelFontSize = patch.fontSize
        if (patch.fontWeight !== undefined) styled.labelFontWeight = patch.fontWeight
        if (patch.fontStyle !== undefined) styled.labelFontStyle = patch.fontStyle
        if (patch.textDecoration !== undefined) styled.labelTextDecoration = patch.textDecoration
        if (patch.textAlign !== undefined) styled.labelTextAlign = patch.textAlign
        return fitLabel(styled, styled.label ?? '', styled.labelFontSize, styled.labelFontFamily, {
          fontWeight: styled.labelFontWeight,
          fontStyle: styled.labelFontStyle,
        }).shape
      })
      commitScene()
      return
    }
    Object.assign(armedTextStyle, patch)
    return
  }
  Object.assign(editor, patch)
  if (editor.kind === 'label' && editor.shapeId) {
    const shape = rectangles.value.find((candidate) => candidate.id === editor.shapeId)
    if (!shape || isText(shape)) return
    const styledShape = { ...shape }
    if ('backgroundColor' in patch) styledShape.fill = patch.backgroundColor
    const fitted = fitLabel(styledShape, editor.text, editor.fontSize, editor.fontFamily, editor)
    replaceRectangle({
      ...fitted.shape,
      label: editor.text || undefined,
      labelFontSize: editor.fontSize,
      labelFontFamily: editor.fontFamily,
      labelFill: editor.fill,
      labelFontWeight: editor.fontWeight,
      labelFontStyle: editor.fontStyle,
      labelTextDecoration: editor.textDecoration,
      labelTextAlign: editor.textAlign,
    })
    editor.x = labelTextX(fitted.shape)
    editor.y = fitted.shape.y + (fitted.shape.height - fitted.layout.height) / 2
    editor.width = labelTextWidth(fitted.shape)
    editor.height = fitted.layout.height
    return
  }
  const layout = layoutText(editor.text, editor.width, editor.fontSize, editor.wrap, editor)
  editor.width = editor.wrap ? editor.width : layout.width
  editor.height = layout.height
}

function finishTextEditor(event?: FocusEvent) {
  if (propertyToolbarInteracting.value) return
  const nextTarget = event?.relatedTarget
  if (nextTarget instanceof HTMLElement && nextTarget.closest('.property-toolbar')) return
  const editor = textEditor.value
  if (!editor) return
  textEditor.value = undefined
  if (props.activeTool === 'text') emit('cancelTool')
  if (!editor.text.trim()) {
    if (editor.kind === 'label' && editor.shapeId) {
      updateLabel(editor.shapeId, undefined)
      return
    }
    if (editor.shapeId) {
      rectangles.value = rectangles.value.filter((shape) => shape.id !== editor.shapeId)
      clearSelection()
      commitScene()
      return
    }
    drawing.settle()
    return
  }
  if (editor.kind === 'label' && editor.shapeId) {
    updateLabel(editor.shapeId, editor.text)
    return
  }
  const shape = textEditorShape(editor)
  if (editor.shapeId) replaceRectangle(shape)
  else rectangles.value.push(shape)
  selectShape(shape)
  if (!editor.shapeId) window.setTimeout(() => selectShape(shape), 0)
  commitScene()
}

function textEditorShape(editor: TextEditor): TextShape {
  const layout = layoutText(editor.text, editor.width, editor.fontSize, editor.wrap, editor)
  return {
    ...fitTextBounds(
      editor.original ?? {
        id: '',
        x: editor.x,
        y: editor.y,
        width: editor.width,
        height: editor.height,
        rotation: 0,
        cornerRadius: 0,
      },
      layout.width,
      layout.height,
    ),
    id: editor.shapeId ?? textDraftId,
    kind: 'text',
    text: editor.text,
    fontSize: editor.fontSize,
    wrap: editor.wrap,
    fill: editor.fill,
    backgroundColor: editor.backgroundColor,
    fontFamily: editor.fontFamily ?? 'shantell',
    fontWeight: editor.fontWeight,
    fontStyle: editor.fontStyle,
    textDecoration: editor.textDecoration,
    textAlign: editor.textAlign,
    rotation: editor.original?.rotation ?? 0,
    cornerRadius: editor.original?.cornerRadius ?? 0,
  }
}

function sceneWithTextDraft() {
  const scene = copyScene()
  const editor = textEditor.value
  if (!editor || editor.kind === 'label') return scene
  const id = editor.shapeId ?? textDraftId
  scene.rectangles = scene.rectangles.filter((shape) => shape.id !== id)
  if (editor.text.trim()) scene.rectangles.push(textEditorShape(editor))
  return scene
}
watch(textEditor, (editor) => {
  if (!editor) drawing.settle()
})
watch(selectedShapeIds, (ids) => drawing.select(ids))
watch(isPanning, (panning) => {
  if (panning) drawing.unfollow()
})
watch([() => viewport.translationX, () => viewport.translationY, () => viewport.scale], () => {
  if (pointerOnScreen) drawing.pointAt(screenToWorld(pointerOnScreen, viewport))
})
watch(
  [() => viewport.translationX, () => viewport.translationY, () => viewport.scale, size],
  () => {
    if (!size.x || !size.y) return
    drawing.showView({ ...screenToWorld(center(), viewport), scale: viewport.scale })
  },
)
watch(
  [followedView, () => size.x, () => size.y],
  ([view]) => {
    if (!view || !size.x || !size.y) return
    const scale = clampScale(view.scale)
    queueViewport({
      scale,
      translationX: size.x / 2 - view.x * scale,
      translationY: size.y / 2 - view.y * scale,
    })
  },
  { immediate: true },
)

function activePeerDraft(): PeerDraft | null {
  if (gestureEdit.value) return gestureEdit.value
  const rectangle = pendingRectangle.value
  if (rectangle) {
    return {
      kind: isDiamond(rectangle) ? 'diamond' : isEllipse(rectangle) ? 'ellipse' : 'rectangle',
      x: rectangle.x,
      y: rectangle.y,
      width: rectangle.width,
      height: rectangle.height,
      cornerRadius: rectangle.cornerRadius,
    }
  }
  const line = pendingLine.value
  if (line) return { kind: line.kind, start: line.start, end: line.end }
  const stroke = pendingDraw.value
  if (stroke?.points.length) {
    return {
      kind: 'freedraw',
      id: stroke.id,
      points: stroke.points,
      strokeWidth: stroke.strokeWidth,
      stroke: stroke.stroke,
      strokeStyle: stroke.strokeStyle,
      opacity: stroke.opacity,
      fill: stroke.fill,
    }
  }
  return null
}

watch(
  [pendingRectangle, pendingLine, () => pendingDraw.value?.points.length ?? 0, gestureEdit],
  () => drawing.preview(activePeerDraft()),
)

function shareGestureEdit() {
  gestureEdit.value = currentGestureEdit()
}

function currentGestureEdit(): PeerEditDraft | undefined {
  const ids = selectedShapeIds.value
  const gesture = selectionGesture ?? lineSelectionGesture
  if (!gesture || !ids.length) return undefined
  if (gesture.kind === 'move') {
    const delta = movedSince(gesture.originalScene, new Set(ids))
    if (!delta || (!delta.x && !delta.y)) return undefined
    return { kind: 'move', dx: delta.x, dy: delta.y, count: ids.length }
  }
  if (selectionGesture?.kind !== 'resize' && selectionGesture?.kind !== 'rotate') return undefined
  const shape = ids.length === 1 ? bindableById(ids[0]!) : undefined
  if (!shape || isText(shape)) return undefined
  const { id, x, y, width, height, rotation } = shape
  const before = selectionGesture.original
  if (
    before.x === x &&
    before.y === y &&
    before.width === width &&
    before.height === height &&
    before.rotation === rotation
  )
    return undefined
  return { kind: 'reshape', id, x, y, width, height, rotation }
}

function movedSince(scene: SceneSnapshot, ids: ReadonlySet<string>): Point | undefined {
  for (const shape of rectangles.value) {
    if (!ids.has(shape.id)) continue
    const before = scene.rectangles.find((candidate) => candidate.id === shape.id)
    if (before) return { x: shape.x - before.x, y: shape.y - before.y }
  }
  for (const line of lines.value) {
    if (!ids.has(line.id)) continue
    const before = scene.lines.find((candidate) => candidate.id === line.id)
    if (before) return { x: line.start.x - before.start.x, y: line.start.y - before.start.y }
  }
  return undefined
}

function beginPropertyToolbarInteraction() {
  propertyToolbarInteracting.value = true
}

function endPropertyToolbarInteraction(event: MouseEvent) {
  propertyToolbarInteracting.value = false
  const activePopup = propertyPopupOpen.value
  if (!activePopup || !(event.target instanceof Element)) return
  const activeControl =
    activePopup === 'color' ? '.property-color-control' : `.property-text-control--${activePopup}`
  if (event.target.closest(activeControl)) return
  propertyPopupOpen.value = undefined
}

function updatePropertyPopupOpen(popup: 'color' | 'font' | 'size', open: boolean) {
  if (open) propertyPopupOpen.value = popup
  else if (propertyPopupOpen.value === popup) propertyPopupOpen.value = undefined
}

function beginPropertyFontSizeEdit() {
  if (propertyFontSizeEditing.value || !textPropertyControlsEnabled.value) return
  propertyPopupOpen.value = undefined
  propertyFontSizeDraft.value = String(propertyFontSize.value)
  propertyFontSizeEditing.value = true
  void nextTick(() => {
    const input = propertyFontSizeInput.value?.inputElement
    input?.focus()
    input?.select()
  })
}

function commitPropertyFontSizeEdit() {
  if (!propertyFontSizeEditing.value) return
  propertyFontSizeEditing.value = false
  const value = propertyFontSizeDraft.value.trim()
  const fontSize = Number.parseInt(value, 10)
  if (/^\d{1,3}$/.test(value) && fontSize >= 1 && fontSize <= MAX_FONT_SIZE) {
    updatePropertyTextStyle({ fontSize })
  }
}

function updatePropertyFontSizeDraft(value: string) {
  propertyFontSizeDraft.value = value.replace(/\D/g, '').slice(0, 3)
}

function cancelPropertyFontSizeEdit() {
  propertyFontSizeEditing.value = false
}

function handlePropertyFontSizePointerUp(event: PointerEvent) {
  if (
    event.pointerType !== 'touch' ||
    !(event.target instanceof Element) ||
    !event.target.closest('.property-text-control--size')
  )
    return
  const now = performance.now()
  if (!lastFontSizeTouch || now - lastFontSizeTouch > 400) {
    lastFontSizeTouch = now
    return
  }
  lastFontSizeTouch = 0
  beginPropertyFontSizeEdit()
}

function updateLabel(id: string, label: string | undefined) {
  const shape = rectangles.value.find((candidate) => candidate.id === id)
  if (!shape || isText(shape)) return
  replaceRectangle({
    ...fitLabel(shape, label ?? '').shape,
    label,
    labelFontSize: shape.labelFontSize ?? 16,
  })
  selectShape(shape)
  commitScene()
}

function beginRectangle(event: PointerEvent, point: Point) {
  const pressed = screenToWorld(point, latestViewport())
  modifiers.alt = event.altKey
  modifiers.bypass = event.ctrlKey || event.metaKey
  const start = modifiers.bypass
    ? pressed
    : snapPoint(pressed, snapTargets([]), viewport.scale).point
  rectangleGesture = { pointerId: event.pointerId, start }
  creationLast = pressed
  latestGesturePoint.value = point
  pendingRectangle.value = shapeFromPoints(start, start, 'pending')
  root.value?.setPointerCapture(event.pointerId)
  event.preventDefault()
}

function updateRectangle(point: Point) {
  if (!rectangleGesture) return
  const end = screenToWorld(point, latestViewport())
  if (isSpacePressed.value && creationLast) {
    rectangleGesture.start.x += end.x - creationLast.x
    rectangleGesture.start.y += end.y - creationLast.y
  }
  creationLast = end
  const references = modifiers.bypass ? [] : snapTargets([])
  const square = isShiftPressed.value
  const snapped = references.length
    ? snapNewShape(rectangleGesture.start, end, references, viewport.scale, {
        square,
        fromCenter: modifiers.alt,
        shape: shapeFromPoints(rectangleGesture.start, rectangleGesture.start, 'pending'),
      })
    : { start: rectangleGesture.start, end }
  pendingRectangle.value = shapeFromPoints(snapped.start, snapped.end, 'pending', square)
  if (modifiers.alt && pendingRectangle.value) {
    const p = pendingRectangle.value,
      c = snapped.start
    pendingRectangle.value = {
      ...p,
      x: c.x - p.width,
      y: c.y - p.height,
      width: p.width * 2,
      height: p.height * 2,
    }
  }
  alignmentGuides.value = alignmentGuidesAt(visualBounds(pendingRectangle.value), references)
  spacingMarkers.value = []
}

function finishRectangle(event: PointerEvent) {
  if (!rectangleGesture || rectangleGesture.pointerId !== event.pointerId) return false
  const rectangle = pendingRectangle.value
  if (rectangle && rectangle.width > 0 && rectangle.height > 0) {
    const isEllipseShape = isEllipse(rectangle)
    const isDiamondShape = isDiamond(rectangle)
    const committed = {
      ...rectangle,
      id: createId(isDiamondShape ? 'diamond' : isEllipseShape ? 'ellipse' : 'rectangle'),
    }
    rectangles.value.push(committed)
    selectShape(committed)
    commitScene()
    if (isDiamondShape) emit('diamondCreated')
    else if (isEllipseShape) emit('ellipseCreated')
    else emit('rectangleCreated')
  }
  pendingRectangle.value = undefined
  drawing.preview(null)
  rectangleGesture = undefined
  latestGesturePoint.value = undefined
  clearSnapFeedback()
  releasePointer(event.pointerId)
  return true
}

function lineToolKind(): LineShape['kind'] {
  return props.activeTool === 'arrow' ? 'arrow' : 'line'
}

function beginLine(event: PointerEvent, point: Point) {
  const pressed = screenToWorld(point, latestViewport())
  modifiers.alt = event.altKey
  modifiers.bypass = event.ctrlKey || event.metaKey
  const placed = modifiers.alt ? { point: pressed } : placeEnd(pressed)
  const start = { ...placed.point }
  lineGesture = { pointerId: event.pointerId, start, last: start, startBinding: placed.binding }
  creationLast = pressed
  const startShape = lineStartShape()
  bindHighlights.value = startShape ? [startShape] : []
  showEndFeedback(placed)
  latestGesturePoint.value = point
  pendingLine.value = lineFromPoints(start, start, 'pending', false, lineToolKind())
  root.value?.setPointerCapture(event.pointerId)
  event.preventDefault()
}

function updateLine(point: Point) {
  if (!lineGesture) return
  const pointer = screenToWorld(point, latestViewport())
  if (isSpacePressed.value && creationLast) {
    lineGesture.start.x += pointer.x - creationLast.x
    lineGesture.start.y += pointer.y - creationLast.y
  }
  creationLast = pointer
  const startShape = lineStartShape()
  const straight = isShiftPressed.value
  const from =
    straight && startShape
      ? routeLine(
          withBinding(
            lineFromPoints(lineGesture.start, pointer, 'pending', false, lineToolKind()),
            'startBinding',
            lineGesture.startBinding,
          ),
          bindableById,
        ).start
      : lineGesture.start
  const aimed = lineFromPoints(from, pointer, 'pending', straight, lineToolKind())
  const placed = modifiers.alt
    ? { point: aimed.end }
    : placeEnd(aimed.end, { excluded: startShape ? [startShape.id] : [], straight, from })
  pendingLine.value = { ...aimed, end: { ...placed.point } }
  if (modifiers.alt)
    pendingLine.value.start = {
      x: 2 * lineGesture.start.x - pendingLine.value.end.x,
      y: 2 * lineGesture.start.y - pendingLine.value.end.y,
    }
  lineGesture.last = pointer
  const line = withBinding(
    withBinding(pendingLine.value, 'startBinding', startShape && lineGesture.startBinding),
    'endBinding',
    placed.binding,
  )
  pendingLine.value = routeLine(line, bindableById)
  const endShape = placed.binding && bindableById(placed.binding.id)
  bindHighlights.value = [startShape, endShape].filter((shape) => shape !== undefined)
  showEndFeedback(placed)
}

function placeEnd(
  pointer: Point,
  options: { excluded?: string[]; straight?: boolean; from?: Point; notAlignedTo?: string[] } = {},
): EndPlacement {
  if (modifiers.bypass) return { point: pointer }
  return placeLineEnd(allShapes.value, pointer, latestViewport().scale, {
    excluded: options.excluded,
    straight: options.straight,
    from: options.from,
    references: snapTargets(options.notAlignedTo ?? []),
  })
}

function showEndFeedback(placed: EndPlacement) {
  endSnap.value = placed.snap
  alignmentGuides.value = placed.guides ?? []
  spacingMarkers.value = []
}

function lineStartShape(): BindableShape | undefined {
  const target = lineGesture?.startBinding?.id
  if (!target || modifiers.alt || modifiers.bypass) return undefined
  return bindableById(target)
}

function finishLine(event: PointerEvent) {
  if (!lineGesture || lineGesture.pointerId !== event.pointerId) return false
  const line = pendingLine.value
  if (
    line &&
    distance(line.start, line.end) > 0 &&
    distance(lineGesture.start, lineGesture.last) > 0
  ) {
    const committed = { ...line, id: createId(line.kind) }
    lines.value.push(committed)
    selectShape(committed)
    commitScene()
    emit('lineCreated')
  }
  pendingLine.value = undefined
  drawing.preview(null)
  lineGesture = undefined
  latestGesturePoint.value = undefined
  clearSnapFeedback()
  releasePointer(event.pointerId)
  return true
}

function startSelection(event: PointerEvent, point: Point) {
  clearSnapFeedback()
  isMoveReady.value = false
  latestGesturePoint.value = point
  const worldPoint = screenToWorld(point, latestViewport())
  const handle = selectionHandleAt(point)
  const rectangleHandle = handle === 'line-curve' ? undefined : handle
  const rectangle = hasMultipleSelection.value
    ? multiSelectionBounds.value
    : selectedLabel.value
      ? selectionFrame.value
      : selectedRectangle.value
  const line = selectedLine.value
  const lineHandle = hasMultipleSelection.value ? undefined : lineSelectionHandleAt(point)
  cycleClickPoint = (event.metaKey || event.ctrlKey) && !handle ? point : undefined
  cycleClickShape = undefined
  if (cycleClickPoint) {
    const hits = [...allShapes.value]
      .reverse()
      .filter((s) => (isLine(s) ? containsLine(s, point) : containsPoint(s, worldPoint)))
    cycleClickShape =
      hits[(hits.findIndex((s) => selectedShapeIds.value.includes(s.id)) + 1) % hits.length]
  }
  shiftClickShape = undefined
  if (event.shiftKey && !rectangleHandle && !lineHandle) {
    const hit = [...allShapes.value]
      .reverse()
      .find((s) => (isLine(s) ? containsLine(s, point) : containsPoint(s, worldPoint)))
    if (hit && selectedShapeIds.value.includes(hit.id)) shiftClickShape = hit
    else if (hit) selectShape(hit, true)
  }
  if (line && lineHandle) {
    isCurving.value = lineHandle === 'curve'
    lineSelectionGesture = {
      pointerId: event.pointerId,
      kind: lineHandle,
      start: worldPoint,
      original: copyLine(line),
      originalScene: copyScene(),
    }
  } else if (rectangle && rectangleHandle) {
    hoveredSelectionHandle.value = rectangleHandle
    selectionGesture = {
      pointerId: event.pointerId,
      kind: isRotateHandle(rectangleHandle)
        ? 'rotate'
        : isCurveHandle(rectangleHandle)
          ? 'curve'
          : 'resize',
      handle: isRotateHandle(rectangleHandle)
        ? undefined
        : isCurveHandle(rectangleHandle)
          ? curveCorner(rectangleHandle)
          : rectangleHandle,
      start: worldPoint,
      original: { ...rectangle },
      originalScene: copyScene(),
      labelOriginal: selectedLabel.value ? { ...selectedLabel.value } : undefined,
      handleStart:
        isRotateHandle(rectangleHandle) || isCurveHandle(rectangleHandle)
          ? undefined
          : resizeHandlePoint(rectangle, rectangleHandle),
    }
    isRotating.value = isRotateHandle(rectangleHandle)
  } else {
    const topHit = [...allShapes.value]
      .reverse()
      .find((s) => (isLine(s) ? containsLine(s, point) : containsPoint(s, worldPoint)))
    const hit = topHit && !isLine(topHit) ? topHit : undefined
    isHoveringSelectedShape.value = Boolean(hit)
    if (hit) {
      const labelHit =
        !event.shiftKey &&
        !event.metaKey &&
        !event.ctrlKey &&
        !isText(hit) &&
        !isImage(hit) &&
        !isFreeDraw(hit) &&
        Boolean(hit.label) &&
        (!hit.groupId || hit.groupId === enteredGroup.value) &&
        containsLabelPoint(hit, worldPoint)
      if (labelHit) selectLabel(hit)
      else selectedLabelId.value = undefined
      if (!selectedShapeIds.value.includes(hit.id) && !selectShape(hit, event.shiftKey)) return
      selectionGesture = {
        pointerId: event.pointerId,
        kind: 'move',
        start: worldPoint,
        original: { ...(hasMultipleSelection.value ? multiSelectionBounds.value! : hit) },
        originalScene: copyScene(),
      }
    } else {
      if (
        hasMultipleSelection.value &&
        selectionFrame.value &&
        containsPoint(selectionFrame.value, worldPoint)
      ) {
        selectionGesture = {
          pointerId: event.pointerId,
          kind: 'move',
          start: worldPoint,
          original: { ...multiSelectionBounds.value! },
          originalScene: copyScene(),
        }
      } else {
        const lineHit = topHit && isLine(topHit) ? topHit : undefined
        if (lineHit) {
          if (!selectedShapeIds.value.includes(lineHit.id) && !selectShape(lineHit, event.shiftKey))
            return
          lineSelectionGesture = {
            pointerId: event.pointerId,
            kind: 'move',
            start: worldPoint,
            original: copyLine(lineHit),
            originalScene: copyScene(),
          }
        } else {
          marqueeGesture = {
            pointerId: event.pointerId,
            start: worldPoint,
            previous: event.shiftKey ? [...selectedShapeIds.value] : [],
          }
          root.value?.setPointerCapture(event.pointerId)
          if (!event.shiftKey) clearSelection()
        }
      }
    }
  }

  if (
    hasMultipleSelection.value &&
    lineSelectionGesture?.kind === 'move' &&
    multiSelectionBounds.value
  ) {
    selectionGesture = {
      pointerId: event.pointerId,
      kind: 'move',
      start: worldPoint,
      original: { ...multiSelectionBounds.value },
      originalScene: copyScene(),
    }
    lineSelectionGesture = undefined
    isCurving.value = false
  }
  duplicateOnDrag =
    event.altKey && (selectionGesture?.kind === 'move' || lineSelectionGesture?.kind === 'move')
  if (!selectionGesture && !lineSelectionGesture) return
  root.value?.setPointerCapture(event.pointerId)
  event.preventDefault()
}

function updateSelection(point: Point, constrainProportions = isShiftPressed.value) {
  applySelectionUpdate(point, constrainProportions)
  shareGestureEdit()
}

function applySelectionUpdate(point: Point, constrainProportions: boolean) {
  const gesture = selectionGesture ?? lineSelectionGesture
  if (gesture?.kind === 'move') {
    if (distance(screenToWorld(point, latestViewport()), gesture.start) * viewport.scale < 3) return
    shiftClickShape = undefined
    cycleClickPoint = undefined
    if (duplicateOnDrag) {
      const rollback = copyScene()
      duplicateSelection(0, false)
      gesture.rollbackScene = rollback
      gesture.originalScene = copyScene()
      duplicateOnDrag = false
    }
  }
  if (lineSelectionGesture) {
    updateLineSelection(point)
    return
  }
  if (!selectionGesture) return
  const pointer = screenToWorld(point, latestViewport())
  const { original } = selectionGesture
  if (isText(original) && !selectionGesture.dragStarted) {
    if (distance(pointer, selectionGesture.start) * latestViewport().scale < TEXT_DRAG_THRESHOLD)
      return
    selectionGesture.dragStarted = true
    selectionGesture.start = pointer
    return
  }
  constrainProportions ||=
    selectionGesture.kind === 'resize' &&
    hasMultipleSelection.value &&
    selectedShapes.value.some((s) => !isLine(s) && (s.rotation % 90 !== 0 || isText(s)))
  const textCornerResize = Boolean(
    (isText(original) || selectionGesture.labelOriginal) &&
    selectionGesture.kind === 'resize' &&
    selectionGesture.handle &&
    isCorner(selectionGesture.handle),
  )
  const dragged = {
    x: pointer.x - selectionGesture.start.x,
    y: pointer.y - selectionGesture.start.y,
  }
  const delta = constrainDelta(dragged)
  const moved = moveRectangle(original, delta)
  const lockedAxis = shiftLockedAxis(dragged)
  const moveSnap =
    selectionGesture.kind === 'move' && !modifiers.bypass
      ? snapMove(
          (hasMultipleSelection.value && movingSnapBounds(selectionGesture.originalScene, delta)) ||
            visualBounds(moved),
          snapTargets(),
          viewport.scale,
          { x: lockedAxis !== 'x', y: lockedAxis !== 'y' },
        )
      : undefined
  const resizeSnap =
    selectionGesture.kind === 'resize' &&
    selectionGesture.handle &&
    !(textCornerResize && !isText(original)) &&
    !modifiers.bypass &&
    !modifiers.alt
      ? snapResize(
          original,
          selectionGesture.handle,
          resizePointer(pointer),
          snapTargets(),
          viewport.scale,
          constrainProportions || textCornerResize,
        )
      : undefined
  if (moveSnap) {
    alignmentGuides.value = moveSnap.alignmentGuides
    spacingMarkers.value = moveSnap.spacingMarkers
  } else if (resizeSnap) {
    alignmentGuides.value = resizeSnap.alignmentGuides
    spacingMarkers.value = []
  } else {
    clearShapeSnapFeedback()
  }
  let next =
    selectionGesture.kind === 'move'
      ? moveSnap
        ? moveRectangle(moved, moveSnap.delta)
        : moved
      : selectionGesture.kind === 'resize' && selectionGesture.handle
        ? isCorner(selectionGesture.handle)
          ? resizeFromCorner(
              original,
              selectionGesture.handle,
              resizeSnap?.point ?? centeredResizePointer(pointer),
              constrainProportions || textCornerResize,
            )
          : resizeFromEdge(
              original,
              selectionGesture.handle,
              resizeSnap?.point ?? centeredResizePointer(pointer),
              constrainProportions,
            )
        : selectionGesture.kind === 'curve' &&
            selectionGesture.handle &&
            isCorner(selectionGesture.handle)
          ? setCornerRadius(
              original,
              selectionGesture.handle,
              curvePointer(original, selectionGesture.handle, pointer, selectionGesture.start),
            )
          : rotateRectangle(original, selectionGesture.start, pointer, constrainProportions)
  if (selectionGesture.kind === 'resize' && modifiers.alt) {
    const c = rectangleCenter(original)
    next = { ...next, x: c.x - next.width / 2, y: c.y - next.height / 2 }
  }
  if (selectionGesture.kind === 'move') {
    if (hasMultipleSelection.value) multiSelectionFrame.value = next
    moveSelectedShapes(selectionGesture.originalScene, {
      x: next.x - original.x,
      y: next.y - original.y,
    })
    return
  }
  if (hasMultipleSelection.value) {
    multiSelectionFrame.value = next
    const source = selectionGesture.originalScene
    for (const shape of [...source.rectangles, ...source.lines]) {
      if (!selectedShapeIds.value.includes(shape.id)) continue
      const transformed = transformShape(shape, original, next)
      if (isLine(transformed))
        replaceLine(detachUnless(transformed, (id) => selectedShapeIds.value.includes(id)))
      else replaceRectangle(transformed)
    }
    return
  }
  if (selectionGesture.labelOriginal) {
    const transformed = transformShape(selectionGesture.labelOriginal, original, next)
    if (!isLine(transformed)) replaceRectangle(transformed)
    return
  }
  if (isFreeDraw(original)) {
    const transformed = transformShape(original, original, next)
    if (isFreeDraw(transformed)) replaceRectangle(transformed)
  } else if (isText(original)) {
    replaceRectangle(
      selectionGesture.kind === 'resize' ? resizeText(original, next, textCornerResize) : next,
    )
  } else replaceRectangle(resizeLabel(original, next))
}

function updateLineSelection(point: Point) {
  if (!lineSelectionGesture) return
  const pointer = screenToWorld(point, latestViewport())
  const { original } = lineSelectionGesture
  const { kind } = lineSelectionGesture
  if (kind === 'move') {
    const dragged = {
      x: pointer.x - lineSelectionGesture.start.x,
      y: pointer.y - lineSelectionGesture.start.y,
    }
    const delta = constrainDelta(dragged)
    const lockedAxis = shiftLockedAxis(dragged)
    const { originalScene } = lineSelectionGesture
    const moving = movingSnapBounds(originalScene, delta)
    const snap =
      moving && !modifiers.bypass
        ? snapMove(moving, snapTargets(), latestViewport().scale, {
            x: lockedAxis !== 'x',
            y: lockedAxis !== 'y',
          })
        : undefined
    alignmentGuides.value = snap?.alignmentGuides ?? []
    spacingMarkers.value = snap?.spacingMarkers ?? []
    moveSelectedShapes(originalScene, {
      x: delta.x + (snap?.delta.x ?? 0),
      y: delta.y + (snap?.delta.y ?? 0),
    })
    return
  }

  if (kind === 'curve') {
    const control = lineControlPoint(original)
    replaceLine(
      setLineCurve(original, {
        x: control.x + pointer.x - lineSelectionGesture.start.x,
        y: control.y + pointer.y - lineSelectionGesture.start.y,
      }),
    )
    return
  }

  const end = kind === 'start' ? 'startBinding' : 'endBinding'
  const other = kind === 'start' ? original.endBinding : original.startBinding
  const straight = isShiftPressed.value
  const turned = rotateLineEndpoint(original, kind, pointer, straight)
  const placed = placeEnd(turned[kind], {
    excluded: [original.id, ...(other ? [other.id] : [])],
    straight,
    from: turned[kind === 'start' ? 'end' : 'start'],
    notAlignedTo: [original.id],
  })
  const moved = { ...turned, [kind]: { ...placed.point } }
  replaceLine(routeLine(withBinding(moved, end, placed.binding), bindableById))
  const target = placed.binding && bindableById(placed.binding.id)
  bindHighlights.value = target ? [target] : []
  showEndFeedback(placed)
}

function finishSelection(event: PointerEvent, restore = false): boolean {
  if (cycleClickPoint && cycleClickShape && !restore) {
    enteredGroup.value = cycleClickShape.groupId
    setSelection([cycleClickShape.id])
  }
  cycleClickPoint = undefined
  if (shiftClickShape && !restore) selectShape(shiftClickShape, true)
  shiftClickShape = undefined
  duplicateOnDrag = false
  if (lineSelectionGesture?.pointerId === event.pointerId) {
    if (restore)
      restoreGestureScene(lineSelectionGesture.rollbackScene ?? lineSelectionGesture.originalScene)
    lineSelectionGesture = undefined
    isCurving.value = false
    latestGesturePoint.value = undefined
    clearSnapFeedback()
    if (!restore) commitScene()
    endGestureEdit(!restore)
    releasePointer(event.pointerId)
    return true
  }
  if (!selectionGesture || selectionGesture.pointerId !== event.pointerId) return false
  if (restore)
    restoreGestureScene(
      selectionGesture.rollbackScene ?? selectionGesture.originalScene,
      selectionGesture.original,
    )
  selectionGesture = undefined
  latestGesturePoint.value = undefined
  isRotating.value = false
  clearSnapFeedback()
  if (!restore) commitScene()
  endGestureEdit(!restore)
  releasePointer(event.pointerId)
  return true
}

function endGestureEdit(committed: boolean) {
  if (!gestureEdit.value) return
  gestureEdit.value = undefined
  drawing.preview(null, committed)
}

function selectionHandleAt(point: Point): SelectionHandle | undefined {
  if (selectedLine.value && !hasMultipleSelection.value) return undefined
  if (!selectionCorners.value) return undefined
  const frame = selectionFrame.value
  const cornerRadius =
    isTextSelected.value && frame
      ? Math.min(8, (frame.height * viewport.scale) / 4, (frame.width * viewport.scale) / 4)
      : HANDLE_HIT_RADIUS
  // SAFETY: the geometry constructor creates only the declared corner/edge keys with their Point values.
  const corner = (Object.entries(selectionCorners.value) as [Corner, Point][]).find(
    ([, cornerPoint]) =>
      distance(point, worldToScreen(cornerPoint, latestViewport())) <= cornerRadius,
  )?.[0]
  if (corner) return corner
  if (showCurveControls.value && visibleCurveHandles.value) {
    // SAFETY: the geometry constructor creates only the declared corner/edge keys with their Point values.
    const curve = (Object.entries(visibleCurveHandles.value) as [Corner, Point][]).find(
      ([, curvePoint]) =>
        distance(point, worldToScreen(curvePoint, latestViewport())) <= HANDLE_HIT_RADIUS,
    )?.[0]
    if (curve) return `curve-${curve}`
  }
  const rotationHandle = rotationHandleAt(point)
  if (rotationHandle) return rotationHandle
  const edgeHitRadius =
    isTextSelected.value && frame
      ? Math.min(
          HANDLE_HIT_RADIUS,
          Math.max(4, (Math.min(frame.width, frame.height) * viewport.scale) / 4),
        )
      : HANDLE_HIT_RADIUS
  return edgeAtPoint(point, edgeHitRadius)
}

function replaceRectangle<T extends RectangleShape>(next: T) {
  const index = rectangles.value.findIndex((rectangle) => rectangle.id === next.id)
  if (index >= 0) rectangles.value.splice(index, 1, next)
}

function replaceLine(next: LineShape) {
  const index = lines.value.findIndex((line) => line.id === next.id)
  if (index >= 0) lines.value.splice(index, 1, next)
}

function previewSelectedStyle(
  patch: Pick<RectangleShape, 'stroke' | 'fill' | 'strokeWidth' | 'strokeStyle' | 'opacity'>,
): boolean {
  if (!selectedShapeIds.value.length) return false
  const selected = new Set(selectedShapeIds.value)
  rectangles.value = rectangles.value.map((shape) =>
    selected.has(shape.id) ? { ...shape, ...patch } : shape,
  )
  lines.value = lines.value.map((shape) =>
    selected.has(shape.id) ? { ...shape, ...patch } : shape,
  )
  return true
}

function updateSelectedStyle(
  patch: Pick<RectangleShape, 'stroke' | 'fill' | 'strokeWidth' | 'strokeStyle' | 'opacity'>,
) {
  if (previewSelectedStyle(patch)) commitScene()
}

function previewSelectedTextStyle(patch: TextStylePatch): boolean {
  if (!selectedTextShapes.value.length) return false
  const selected = new Set(selectedShapeIds.value)
  rectangles.value = rectangles.value.map((shape) => {
    if (!selected.has(shape.id) || !isText(shape)) return shape
    const next = { ...shape, ...patch }
    if (!(
      'fontSize' in patch ||
      'fontFamily' in patch ||
      'fontWeight' in patch ||
      'fontStyle' in patch
    ))
      return next
    const layout = layoutText(next.text, next.width, next.fontSize, next.wrap, next)
    return fitTextBounds(next, layout.width, layout.height)
  })
  return true
}

function updateSelectedTextStyle(patch: TextStylePatch) {
  if (previewSelectedTextStyle(patch)) commitScene()
}

function applyObjectColor(color: ObjectColor) {
  const selected = new Set(selectedShapeIds.value)
  rectangles.value = rectangles.value.map((shape) =>
    selected.has(shape.id) ? { ...shape, stroke: color.border, fill: color.fill } : shape,
  )
  lines.value = lines.value.map((shape) =>
    selected.has(shape.id) ? { ...shape, stroke: color.border } : shape,
  )
  commitScene()
}

function applySolidColor(color: string) {
  if (props.activeTool === 'draw') {
    drawStyle.stroke = color
    return
  }
  if (textEditor.value) {
    textEditor.value.fill = color
    if (textEditor.value.kind === 'label' && textEditor.value.shapeId) {
      const shape = rectangles.value.find((candidate) => candidate.id === textEditor.value?.shapeId)
      if (shape && !isText(shape)) replaceRectangle({ ...shape, labelFill: color })
    }
    return
  }
  if (selectedLabel.value?.label) {
    rectangles.value = rectangles.value.map((shape) =>
      shape.id === selectedLabel.value?.id ? { ...shape, labelFill: color } : shape,
    )
    commitScene()
    return
  }
  if (!selectedShapes.value.length && props.activeTool === 'text') {
    armedTextStyle.fill = color
    return
  }
  const selected = new Set(selectedShapeIds.value)
  rectangles.value = rectangles.value.map((shape) => {
    if (!selected.has(shape.id)) return shape
    return isFreeDraw(shape) ? { ...shape, stroke: color } : { ...shape, fill: color }
  })
  lines.value = lines.value.map((shape) => {
    if (!selected.has(shape.id)) return shape
    const colored = { ...shape, stroke: color }
    if (shape.kind === 'arrow') colored.arrowHeadFill = color
    return colored
  })
  commitScene()
}

function applyCustomPropertyColor(color: string | undefined, target?: 'border' | 'fill') {
  if (props.activeTool === 'draw') {
    if (target === 'border') drawStyle.stroke = color ?? null
    else drawStyle.fill = color ?? 'none'
    return
  }
  if (textPropertyControlsEnabled.value) {
    return updatePropertyTextStyle(
      target === 'border' ? { backgroundColor: color } : { fill: color },
    )
  }
  const line = selectedShapes.value.at(-1)
  if (line && isLine(line) && selectedShapes.value.every(isLine) && target === 'fill') {
    const selected = new Set(selectedShapeIds.value)
    lines.value = lines.value.map((shape) => {
      if (!selected.has(shape.id)) return shape
      return shape.kind === 'arrow'
        ? { ...shape, arrowHeadFill: color }
        : { ...shape, stroke: color ?? null }
    })
    commitScene()
    return
  }
  if (color === undefined) {
    if (target === 'border') return updateSelectedStyle({ stroke: null })
    if (selectedShapes.value.length) return updateSelectedStyle({ fill: undefined })
    armedTextStyle.fill = undefined
    return
  }
  if (selectedShapes.value.some(isFreeDraw))
    return updateSelectedStyle(target === 'border' ? { stroke: color } : { fill: color })
  if (usesSolidColorPalette.value) return applySolidColor(color)
  updateSelectedStyle(target === 'border' ? { stroke: color } : { fill: color })
}

function applyCustomPropertyStyle(patch: Pick<RectangleShape, 'strokeWidth' | 'strokeStyle'>) {
  if (props.activeTool === 'draw') {
    Object.assign(drawStyle, patch)
    return
  }
  updateSelectedStyle(patch)
}

function reorderedSelectedShapes(action: 'front' | 'forward' | 'backward' | 'back') {
  const selected = new Set(selectedShapeIds.value)
  let ordered = [...allShapes.value]
  if (!selected.size) return
  if (action === 'front')
    ordered = [
      ...ordered.filter((shape) => !selected.has(shape.id)),
      ...ordered.filter((shape) => selected.has(shape.id)),
    ]
  else if (action === 'back')
    ordered = [
      ...ordered.filter((shape) => selected.has(shape.id)),
      ...ordered.filter((shape) => !selected.has(shape.id)),
    ]
  else if (action === 'forward') {
    for (let index = ordered.length - 1; index > 0; index--) {
      if (selected.has(ordered[index - 1]!.id) && !selected.has(ordered[index]!.id))
        [ordered[index - 1], ordered[index]] = [ordered[index]!, ordered[index - 1]!]
    }
  } else {
    for (let index = 0; index < ordered.length - 1; index++) {
      if (selected.has(ordered[index + 1]!.id) && !selected.has(ordered[index]!.id))
        [ordered[index], ordered[index + 1]] = [ordered[index + 1]!, ordered[index]!]
    }
  }
  return ordered.some((shape, index) => shape.id !== allShapes.value[index]!.id)
    ? ordered
    : undefined
}

function reorderSelectedShapes(action: 'front' | 'forward' | 'backward' | 'back') {
  const ordered = reorderedSelectedShapes(action)
  if (!ordered) return
  const order = new Map(ordered.map((shape, index) => [shape.id, index + 1]))
  rectangles.value = rectangles.value.map((shape) => ({ ...shape, order: order.get(shape.id) }))
  lines.value = lines.value.map((shape) => ({ ...shape, order: order.get(shape.id) }))
  commitScene()
}

function clearShapeSnapFeedback() {
  alignmentGuides.value = []
  spacingMarkers.value = []
}

function snapTargets(excluded: string[] = selectedShapeIds.value): Bounds[] {
  const view = latestViewport()
  const topLeft = screenToWorld({ x: 0, y: 0 }, view)
  const bottomRight = screenToWorld(size, view)
  const skipped = new Set(excluded)
  const carried = (line: LineShape) =>
    [line.startBinding, line.endBinding].some((binding) => binding && skipped.has(binding.id))
  return snapReferences(
    [
      ...rectangles.value.filter((shape) => !skipped.has(shape.id)),
      ...lines.value.filter((line) => !skipped.has(line.id) && !carried(line)),
    ],
    boundsFrom(topLeft.x, topLeft.y, bottomRight.x, bottomRight.y),
  )
}

function clearSnapFeedback() {
  clearShapeSnapFeedback()
  bindHighlights.value = []
  endSnap.value = undefined
}

function updateSelectionHover(point: Point) {
  const worldPoint = screenToWorld(point, latestViewport())
  isHoveringSelectedShape.value = Boolean(
    selectedRectangle.value && containsPoint(selectedRectangle.value, worldPoint),
  )
  const lineHandle = hasMultipleSelection.value ? undefined : lineSelectionHandleAt(point)
  const handle = selectionHandleAt(point) ?? (lineHandle === 'curve' ? 'line-curve' : undefined)
  hoveredSelectionHandle.value = handle
  if (handle) {
    isMoveReady.value = false
    return
  }
  isMoveReady.value =
    (hasMultipleSelection.value &&
      selectionFrame.value &&
      containsPoint(selectionFrame.value, worldPoint)) ||
    rectangles.value.some((rectangle) => containsPoint(rectangle, worldPoint)) ||
    lines.value.some((line) => containsLine(line, point))
}

function updateLinkHover(point: Point) {
  const worldPoint = screenToWorld(point, latestViewport())
  const shape = [...allShapes.value]
    .reverse()
    .find(
      (candidate) =>
        candidate.link &&
        (isLine(candidate) ? containsLine(candidate, point) : containsPoint(candidate, worldPoint)),
    )
  if (!shape?.link) {
    linkHover.value = undefined
    return
  }
  const frame = bounds([shape])!
  linkHover.value = {
    link: shape.link.replace(/^https?:\/\//i, '').replace(/\/$/, ''),
    point: worldToScreen({ x: frame.x + frame.width / 2, y: frame.y }, latestViewport()),
  }
}

function lineSelectionHandleAt(point: Point): LineHandle | undefined {
  const line = selectedLine.value
  if (!line) return undefined
  if (distance(point, worldToScreen(line.start, latestViewport())) <= HANDLE_HIT_RADIUS)
    return 'start'
  if (distance(point, worldToScreen(line.end, latestViewport())) <= HANDLE_HIT_RADIUS) return 'end'
  if (distance(point, worldToScreen(lineControlPoint(line), latestViewport())) <= HANDLE_HIT_RADIUS)
    return 'curve'
  return undefined
}

function centeredResizePointer(pointer: Point): Point {
  const point = resizePointer(pointer)
  const start = selectionGesture?.handleStart
  return modifiers.alt && start
    ? { x: start.x + 2 * (point.x - start.x), y: start.y + 2 * (point.y - start.y) }
    : point
}
function resizePointer(pointer: Point): Point {
  if (!selectionGesture?.handleStart) return pointer
  return {
    x: selectionGesture.handleStart.x + pointer.x - selectionGesture.start.x,
    y: selectionGesture.handleStart.y + pointer.y - selectionGesture.start.y,
  }
}

function curvePointer(
  rectangle: RectangleShape,
  corner: Corner,
  pointer: Point,
  start: Point,
): Point {
  const radius = rectangle.cornerRadius
  const center = rectangleCenter(rectangle)
  const x =
    corner === 'northwest' || corner === 'southwest'
      ? rectangle.x + radius
      : rectangle.x + rectangle.width - radius
  const y =
    corner === 'northwest' || corner === 'northeast'
      ? rectangle.y + radius
      : rectangle.y + rectangle.height - radius
  const origin = rotatePoint({ x, y }, center, rectangle.rotation)
  return { x: origin.x + pointer.x - start.x, y: origin.y + pointer.y - start.y }
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

function rotationHandlePoint(corner: Point, center: Point): Point {
  const direction = { x: corner.x - center.x, y: corner.y - center.y }
  const length = Math.hypot(direction.x, direction.y) || 1
  return {
    x: corner.x + (direction.x / length) * ROTATION_HANDLE_OFFSET,
    y: corner.y + (direction.y / length) * ROTATION_HANDLE_OFFSET,
  }
}

function rotationCursorUrl(angle: number): string {
  const bodyStart = rotateCursorSvg.indexOf('>') + 1
  const bodyEnd = rotateCursorSvg.lastIndexOf('</svg>')
  const svg = `${rotateCursorSvg.slice(0, bodyStart)}<g transform="rotate(${angle.toFixed(2)} 12 12)">${rotateCursorSvg.slice(bodyStart, bodyEnd)}</g></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

function rotationHandleAt(point: Point): RotationHandle | undefined {
  const handles = rotationHandles.value
  if (!handles) return undefined
  // SAFETY: the geometry constructor creates only the declared corner/edge keys with their Point values.
  const corner = (Object.entries(handles) as [Corner, Point][]).find(
    ([, handle]) => distance(point, handle) <= ROTATION_HIT_RADIUS,
  )?.[0]
  return corner ? `rotate-${corner}` : undefined
}

function refreshActiveGesture() {
  if (!latestGesturePoint.value) return
  if (rectangleGesture) updateRectangle(latestGesturePoint.value)
  else if (lineGesture) updateLine(latestGesturePoint.value)
  else if (selectionGesture || lineSelectionGesture) updateSelection(latestGesturePoint.value)
}

function resizeHandlePoint(rectangle: RectangleShape, handle: ResizeHandle): Point {
  const corners = rectangleCorners(rectangle)
  if (isCorner(handle)) return corners[handle]
  const center = rectangleCenter(rectangle)
  const points: Record<Edge, Point> = {
    north: rotatePoint({ x: center.x, y: rectangle.y }, center, rectangle.rotation),
    east: rotatePoint(
      { x: rectangle.x + rectangle.width, y: center.y },
      center,
      rectangle.rotation,
    ),
    south: rotatePoint(
      { x: center.x, y: rectangle.y + rectangle.height },
      center,
      rectangle.rotation,
    ),
    west: rotatePoint({ x: rectangle.x, y: center.y }, center, rectangle.rotation),
  }
  return points[handle]
}

function edgeAtPoint(point: Point, hitRadius: number): Edge | undefined {
  if (!selectionCorners.value) return undefined
  const corners = selectionCorners.value
  const edges: Partial<Record<Edge, [Point, Point]>> = {
    north: [corners.northwest, corners.northeast],
    east: [corners.northeast, corners.southeast],
    south: [corners.southwest, corners.southeast],
    west: [corners.northwest, corners.southwest],
  }
  if (isTextSelected.value) {
    delete edges.north
    delete edges.south
  }
  // SAFETY: the geometry constructor creates only the declared corner/edge keys with their Point values.
  return (Object.entries(edges) as [Edge, [Point, Point]][]).find(
    ([, [start, end]]) =>
      distanceToSegment(
        point,
        worldToScreen(start, latestViewport()),
        worldToScreen(end, latestViewport()),
      ) <= hitRadius,
  )?.[0]
}

function distanceToSegment(point: Point, start: Point, end: Point): number {
  const delta = { x: end.x - start.x, y: end.y - start.y }
  const lengthSquared = delta.x ** 2 + delta.y ** 2
  if (lengthSquared === 0) return distance(point, start)
  const projection = Math.max(
    0,
    Math.min(1, ((point.x - start.x) * delta.x + (point.y - start.y) * delta.y) / lengthSquared),
  )
  return distance(point, { x: start.x + delta.x * projection, y: start.y + delta.y * projection })
}

function containsLine(line: LineShape, point: Point): boolean {
  const samples = 20
  const hitRadius = Math.max(
    LINE_HIT_RADIUS,
    line.kind === 'arrow' ? (line.strokeWidth ?? 2) * 2.2 : 0,
  )
  for (
    let index = 1, previous = worldToScreen(linePointAt(line, 0), latestViewport());
    index <= samples;
    index++
  ) {
    const current = worldToScreen(linePointAt(line, index / samples), latestViewport())
    if (distanceToSegment(point, previous, current) <= hitRadius) return true
    previous = current
  }
  return false
}

function copyLine(line: LineShape): LineShape {
  return {
    ...line,
    start: { ...line.start },
    end: { ...line.end },
    curve: typeof line.curve === 'object' ? { ...line.curve } : line.curve,
  }
}

let releasingPointer = false
function releasePointer(pointerId: number) {
  const element = root.value
  if (!element?.hasPointerCapture(pointerId)) return
  releasingPointer = true
  try {
    element.releasePointerCapture(pointerId)
  } finally {
    releasingPointer = false
  }
}

function isCorner(handle: ResizeHandle): handle is Corner {
  return (
    handle === 'northwest' ||
    handle === 'northeast' ||
    handle === 'southeast' ||
    handle === 'southwest'
  )
}

function curveCorner(handle: CurveHandle): Corner {
  // SAFETY: CurveHandle is exactly the template literal curve-${Corner}; only its fixed prefix is removed.
  return handle.slice('curve-'.length) as Corner
}

function isCurveHandle(handle: SelectionHandle): handle is CurveHandle {
  return handle.startsWith('curve-')
}

function isRotateHandle(handle: SelectionHandle | undefined): handle is RotationHandle {
  return handle === 'rotate' || Boolean(handle?.startsWith('rotate-'))
}

function resizeText(original: TextShape, next: RectangleShape, scaleFont: boolean): TextShape {
  const scale = Math.max(8 / original.fontSize, next.width / original.width)
  const fontSize = normalizeFontSize(scaleFont ? original.fontSize * scale : original.fontSize)
  const width = scaleFont ? original.width * scale : Math.max(24, next.width)
  const wrap = !scaleFont || original.wrap
  const layout = layoutText(original.text, width, fontSize, wrap, original)
  const handle = selectionGesture?.handle
  const anchor = {
    x: handle === 'west' || handle === 'northwest' || handle === 'southwest' ? 1 : 0,
    y: handle === 'northwest' || handle === 'northeast' ? 1 : 0,
  }
  const bounds = fitTextBounds(
    next,
    layout.width,
    layout.height,
    modifiers.alt ? { x: 0.5, y: 0.5 } : anchor,
  )
  return { ...original, ...bounds, fontSize, wrap }
}

function fitTextBounds(
  shape: RectangleShape,
  width: number,
  height: number,
  anchor: Point = { x: 0, y: 0 },
): RectangleShape {
  const anchorPoint = rotatePoint(
    { x: shape.x + shape.width * anchor.x, y: shape.y + shape.height * anchor.y },
    rectangleCenter(shape),
    shape.rotation,
  )
  const center = rotatePoint(
    { x: anchorPoint.x + width * (0.5 - anchor.x), y: anchorPoint.y + height * (0.5 - anchor.y) },
    anchorPoint,
    shape.rotation,
  )
  return { ...shape, x: center.x - width / 2, y: center.y - height / 2, width, height }
}

function resizeLabel(original: RectangleShape, next: RectangleShape): RectangleShape {
  if (!original.label) return next
  const scale = Math.min(next.width / original.width, next.height / original.height)
  return {
    ...next,
    labelFontSize: normalizeFontSize(
      Math.max(MIN_LABEL_FONT_SIZE, (original.labelFontSize ?? 16) * scale),
    ),
  }
}

function labelSelectionBounds(shape: RectangleShape): RectangleShape {
  const layout = labelLayout(shape, shape.label ?? '')
  const innerWidth = labelTextWidth(shape)
  const width =
    labelTextAlign(shape) === 'justify' && layout.lines.length > 1
      ? innerWidth
      : Math.min(innerWidth, Math.max(shape.labelFontSize ?? 16, layout.contentWidth))
  const x =
    labelTextAlign(shape) === 'left' || labelTextAlign(shape) === 'justify'
      ? labelTextX(shape)
      : labelTextAlign(shape) === 'right'
        ? labelTextX(shape) + innerWidth - width
        : shape.x + (shape.width - width) / 2
  return {
    ...shape,
    x,
    y: shape.y + (shape.height - layout.height) / 2,
    width,
    height: layout.height,
    cornerRadius: 0,
  }
}

function containsLabelPoint(shape: RectangleShape, point: Point): boolean {
  const local = rotatePoint(point, rectangleCenter(shape), -shape.rotation)
  const box = labelSelectionBounds(shape)
  return (
    local.x >= box.x &&
    local.x <= box.x + box.width &&
    local.y >= box.y &&
    local.y <= box.y + box.height
  )
}

function fitLabel(
  shape: RectangleShape,
  text: string,
  fontSize = shape.labelFontSize ?? 16,
  fontFamily: TextFontFamily = shape.labelFontFamily ?? 'shantell',
  style: Pick<TextShape, 'fontWeight' | 'fontStyle'> = {},
) {
  const layout = labelLayout(shape, text, fontSize, fontFamily, style)
  const scale =
    isEllipse(shape) || isDiamond(shape)
      ? Math.max(1, ((layout.height + LABEL_PADDING * 2) * Math.SQRT2) / shape.height)
      : 1
  const width = shape.width * scale
  const height =
    isEllipse(shape) || isDiamond(shape)
      ? shape.height * scale
      : Math.max(shape.height, layout.height + LABEL_PADDING * 2)
  return {
    shape: {
      ...shape,
      x: shape.x - (width - shape.width) / 2,
      y: shape.y - (height - shape.height) / 2,
      width,
      height,
    },
    layout,
  }
}

function shapeFromPoints(
  start: Point,
  end: Point,
  id: string,
  constrainProportions = false,
): RectangleShape {
  if (props.activeTool === 'ellipse') return ellipseFromPoints(start, end, id, constrainProportions)
  if (props.activeTool === 'diamond') return diamondFromPoints(start, end, id, constrainProportions)
  return rectangleFromPoints(start, end, id, constrainProportions)
}

function traceLaser(world: Point, time: number, newStroke = false) {
  laserTrail.value?.add(world, newStroke, time)
  if (!newStroke && laserSent && distance(world, laserSent) * viewport.scale < 1) return
  laserSent = world
  drawing.laser(world, newStroke)
}

function beginDraw(event: PointerEvent, point: Point) {
  const world = screenToWorld(point, latestViewport())
  drawPointerId = event.pointerId
  pendingDraw.value = {
    id: createId('draw'),
    kind: 'freedraw',
    points: [world],
    pressures: [event.pressure],
    simulatePressure: true,
    x: world.x,
    y: world.y,
    width: 0,
    height: 0,
    rotation: 0,
    cornerRadius: 0,
    stroke: drawStyle.stroke,
    fill: drawStyle.fill,
    strokeWidth: drawStyle.strokeWidth,
    strokeStyle: drawStyle.strokeStyle,
    opacity: drawStyle.opacity,
  }
  root.value?.setPointerCapture(event.pointerId)
  event.preventDefault()
}

function updateDraw(event: PointerEvent) {
  const shape = pendingDraw.value
  if (!shape) return
  const samples = event.getCoalescedEvents?.()
  for (const sample of samples?.length ? samples : [event]) {
    const point = screenToWorld(localPoint(sample), latestViewport())
    if (distance(point, shape.points.at(-1)!) * viewport.scale < 1) continue
    shape.points.push(point)
    shape.pressures.push(sample.pressure)
  }
  const first = shape.points[0]!
  const last = shape.points.at(-1)!
  if (shape.points.length > 2 && distance(first, last) * viewport.scale <= LOOP_CLOSE_DISTANCE) {
    shape.points[shape.points.length - 1] = { ...first }
  }
  Object.assign(shape, pointBounds(shape.points))
}

function finishDraw(event: PointerEvent) {
  if (drawPointerId !== event.pointerId || !pendingDraw.value) return false
  if (event.type === 'pointerup') updateDraw(event)
  const drawn = pendingDraw.value
  const loop = closedLoop(drawn, LOOP_CLOSE_DISTANCE / latestViewport().scale)
  const points = loop?.points ?? [...drawn.points]
  const shape = {
    ...drawn,
    ...pointBounds(points),
    points,
    pressures: loop?.pressures ?? [...drawn.pressures],
  }
  rectangles.value.push(shape)
  pendingDraw.value = undefined
  drawing.preview(null, true)
  drawPointerId = undefined
  commitScene()
  releasePointer(event.pointerId)
  return true
}

function beginErase(event: PointerEvent, point: Point) {
  eraserPointerId = event.pointerId
  eraseOriginal = copyScene()
  erasedShapeIds.value = []
  eraserLastPoint = screenToWorld(point, latestViewport())
  eraserTrail.value?.add(eraserLastPoint, true, event.timeStamp)
  root.value?.setPointerCapture(event.pointerId)
  updateErase(event)
  event.preventDefault()
}

function updateErase(event: PointerEvent) {
  if (eraserPointerId !== event.pointerId) return
  const next = screenToWorld(localPoint(event), latestViewport())
  const previous = eraserLastPoint ?? next
  eraserLastPoint = next
  eraserTrail.value?.add(next, false, event.timeStamp)
  const hits = allShapes.value
    .filter((shape) => eraseHit(shape, previous, next))
    .flatMap((shape) =>
      shape.groupId
        ? allShapes.value
            .filter((candidate) => candidate.groupId === shape.groupId)
            .map((candidate) => candidate.id)
        : [shape.id],
    )
  const ids = new Set(erasedShapeIds.value)
  for (const id of hits) {
    if (event.altKey) ids.delete(id)
    else ids.add(id)
  }
  erasedShapeIds.value = [...ids]
}

function eraseHit(shape: Shape, start: Point, end: Point): boolean {
  const radius = Math.max(
    (shape.strokeWidth ?? 2) / 2 + 6 / viewport.scale,
    isLine(shape) && shape.kind === 'arrow' ? ((shape.strokeWidth ?? 2) * 2.2) / viewport.scale : 0,
  )
  if (isFreeDraw(shape) && shape.points.length === 1) {
    return distanceToSegment(shape.points[0]!, start, end) <= radius
  }
  const frame = bounds([shape])!
  if (
    Math.max(start.x, end.x) < frame.x - radius ||
    Math.min(start.x, end.x) > frame.x + frame.width + radius ||
    Math.max(start.y, end.y) < frame.y - radius ||
    Math.min(start.y, end.y) > frame.y + frame.height + radius
  )
    return false
  if (!isLine(shape) && (isText(shape) || isImage(shape))) {
    if (containsPoint(shape, start) || containsPoint(shape, end)) return true
    const corners = Object.values(rectangleCorners(shape))
    return corners.some(
      (point, index) =>
        segmentDistance(start, end, point, corners[(index + 1) % corners.length]!) <= radius,
    )
  }
  const object = root.value?.querySelector(`[data-shape-id="${CSS.escape(shape.id)}"]`)
  const geometry = object?.querySelectorAll<SVGGeometryElement>('path, rect, ellipse')
  if (!geometry) return false
  for (const element of geometry) {
    const length = element.getTotalLength()
    const steps = Math.max(1, Math.ceil((length * viewport.scale) / 2))
    const worldPoint = (offset: number): Point => {
      const point = element.getPointAtLength(offset)
      return isLine(shape) || isFreeDraw(shape)
        ? point
        : rotatePoint(point, rectangleCenter(shape), shape.rotation)
    }
    let previous = worldPoint(0)
    for (let index = 1; index <= steps; index++) {
      const current = worldPoint((length * index) / steps)
      if (segmentDistance(start, end, previous, current) <= radius) return true
      previous = current
    }
  }
  return false
}

function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  const cross = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  if (
    Math.max(a.x, b.x) >= Math.min(c.x, d.x) &&
    Math.max(c.x, d.x) >= Math.min(a.x, b.x) &&
    Math.max(a.y, b.y) >= Math.min(c.y, d.y) &&
    Math.max(c.y, d.y) >= Math.min(a.y, b.y) &&
    cross(a, b, c) * cross(a, b, d) <= 0 &&
    cross(c, d, a) * cross(c, d, b) <= 0
  )
    return 0
  return Math.min(
    distanceToSegment(a, c, d),
    distanceToSegment(b, c, d),
    distanceToSegment(c, a, b),
    distanceToSegment(d, a, b),
  )
}

function finishErase(event: PointerEvent) {
  if (eraserPointerId !== event.pointerId) return false
  if (event.type === 'pointerup') updateErase(event)
  const ids = [...erasedShapeIds.value]
  eraserPointerId = undefined
  eraserLastPoint = undefined
  erasedShapeIds.value = []
  eraseOriginal = undefined
  if (ids.length) deleteShapes(ids)
  releasePointer(event.pointerId)
  return true
}

function resizeCursor(
  handle: SelectionHandle | undefined,
): 'ns' | 'ew' | 'nwse' | 'nesw' | undefined {
  if (!handle || isRotateHandle(handle) || handle === 'line-curve' || isCurveHandle(handle))
    return undefined
  const rotation = selectionFrame.value?.rotation ?? 0
  if (handle === 'north' || handle === 'south') return cursorForAngle(rotation + 90)
  if (handle === 'east' || handle === 'west') return cursorForAngle(rotation)
  return cursorForAngle(rotation + (handle === 'northwest' || handle === 'southeast' ? 45 : 135))
}

function cursorForAngle(angle: number): 'ns' | 'ew' | 'nwse' | 'nesw' {
  const directions = ['ew', 'nwse', 'ns', 'nesw'] as const
  const normalized = ((angle % 180) + 180) % 180
  return directions[Math.round(normalized / 45) % directions.length]
}

function onPointerDown(event: PointerEvent) {
  const checkedEventTarget = event.target
  if (!(checkedEventTarget instanceof Element)) return

  if (drawingLoading.value || editableTarget(event.target) || checkedEventTarget.closest('button'))
    return
  root.value?.focus({ preventScroll: true })
  isShiftPressed.value = event.shiftKey
  if (event.button === 2) return
  if (!editable.value) {
    const point = localPoint(event)
    pointers.set(event.pointerId, { ...point, pointerType: event.pointerType })
    root.value?.setPointerCapture(event.pointerId)
    if (pointers.size === 2) beginPinch()
    else {
      singlePointerStart = { point, viewport: latestViewport() }
      isPanning.value = true
    }
    event.preventDefault()
    return
  }
  if (textEditor.value) {
    const creatingText = textEditor.value.kind === 'text' && !textEditor.value.shapeId
    finishTextEditor()
    if (creatingText) {
      event.preventDefault()
      return
    }
  }

  const point = localPoint(event)
  if (croppingImage.value && event.button === 0) {
    beginCropSelection(event, point)
    return
  }
  if (
    props.activeTool === 'laser' &&
    event.button === 0 &&
    !isSpacePressed.value &&
    !isPanning.value
  ) {
    laserPointerId = event.pointerId
    pointers.set(event.pointerId, { ...point, pointerType: event.pointerType })
    root.value?.setPointerCapture(event.pointerId)
    traceLaser(screenToWorld(point, latestViewport()), event.timeStamp, true)
    event.preventDefault()
    return
  }
  if (props.activeTool === 'draw' && event.button === 0 && !isSpacePressed.value) {
    beginDraw(event, point)
    return
  }
  if (props.activeTool === 'eraser' && event.button === 0 && !isSpacePressed.value) {
    beginErase(event, point)
    return
  }
  if (event.pointerType === 'touch') {
    const contacts = [...pointers.entries()].filter(([, p]) => p.pointerType === 'touch')
    if (contacts.length) {
      cancelGesture()
      for (const [id, sample] of contacts) pointers.set(id, sample)
      pointers.set(event.pointerId, { ...point, pointerType: 'touch' })
      for (const id of pointers.keys()) root.value?.setPointerCapture(id)
      beginPinch()
      event.preventDefault()
      return
    }
    pointers.set(event.pointerId, { ...point, pointerType: 'touch' })
  }
  if (props.activeTool === 'lasso' && event.button === 0 && !isSpacePressed.value) {
    beginLasso(event, point)
    return
  }
  if (
    ['rectangle', 'diamond', 'ellipse'].includes(props.activeTool ?? '') &&
    event.button === 0 &&
    !isSpacePressed.value
  ) {
    beginRectangle(event, point)
    return
  }
  if (
    ['line', 'arrow'].includes(props.activeTool ?? '') &&
    event.button === 0 &&
    !isSpacePressed.value
  ) {
    beginLine(event, point)
    return
  }
  if (props.activeTool === 'text' && event.button === 0 && !isSpacePressed.value) {
    beginText(event, point)
    return
  }
  if (props.activeTool === 'image' && event.button === 0 && !isSpacePressed.value) {
    openImagePicker(point)
    event.preventDefault()
    return
  }
  if (props.activeTool === 'select' && event.button === 0 && !isSpacePressed.value) {
    const repeatedClick =
      lastSelectPointerDown &&
      event.timeStamp - lastSelectPointerDown.time < 500 &&
      distance(point, lastSelectPointerDown.point) < 6
    lastSelectPointerDown = { time: event.timeStamp, point }
    if (repeatedClick) {
      event.preventDefault()
      return
    }
    if (event.ctrlKey || event.metaKey) {
      const worldPoint = screenToWorld(point, latestViewport())
      const linked = [...allShapes.value]
        .reverse()
        .find(
          (shape) =>
            shape.link &&
            (isLine(shape) ? containsLine(shape, point) : containsPoint(shape, worldPoint)),
        )
      if (linked?.link) {
        window.open(linked.link, '_blank', 'noopener,noreferrer')
        event.preventDefault()
        return
      }
    }
    startSelection(event, point)
    return
  }

  const isTouch = event.pointerType === 'touch'
  const isPen = event.pointerType === 'pen'
  const isMiddleButton = event.button === 1
  const isSpacePan = event.button === 0 && isSpacePressed.value
  const canTrack = isTouch || isPen || isMiddleButton || isSpacePan
  if (!canTrack || awaitingTouchRelease.value) return

  pointers.set(event.pointerId, { ...point, pointerType: event.pointerType })
  root.value?.setPointerCapture(event.pointerId)
  event.preventDefault()

  if (pointers.size === 2) {
    beginPinch()
    return
  }

  if (pointers.size === 1) {
    if (isTouch || isMiddleButton || isSpacePan) {
      singlePointerStart = { point, viewport: latestViewport() }
      isPanning.value = true
    }
  }
}

function onPointerLeave() {
  linkHover.value = undefined
  pointerOnScreen = null
  drawing.pointAt(null)
}

function onPointerMove(event: PointerEvent) {
  pointAt(event)
  modifiers.alt = event.altKey
  modifiers.bypass = event.ctrlKey || event.metaKey
  if (drawPointerId === event.pointerId) {
    updateDraw(event)
    event.preventDefault()
    return
  }
  if (eraserPointerId === event.pointerId) {
    updateErase(event)
    event.preventDefault()
    return
  }
  if (pointers.has(event.pointerId))
    pointers.set(event.pointerId, { ...localPoint(event), pointerType: event.pointerType })
  if (lassoGesture?.pointerId === event.pointerId) {
    updateLasso(event)
    return
  }
  if (cropGesture?.pointerId === event.pointerId) {
    updateCropSelection(localPoint(event))
    event.preventDefault()
    return
  }
  if (marqueeGesture?.pointerId === event.pointerId) {
    const frame = rectangleFromPoints(
      marqueeGesture.start,
      screenToWorld(localPoint(event), latestViewport()),
      'marquee',
    )
    marquee.value = frame
    const hits = allShapes.value.filter((shape) => {
      const b = bounds([shape])!
      return (
        b.x <= frame.x + frame.width &&
        b.x + b.width >= frame.x &&
        b.y <= frame.y + frame.height &&
        b.y + b.height >= frame.y
      )
    })
    const groups = new Set(hits.map((s) => s.groupId).filter(Boolean))
    setSelection([
      ...new Set([
        ...marqueeGesture.previous,
        ...allShapes.value
          .filter((s) => hits.includes(s) || (s.groupId && groups.has(s.groupId)))
          .map((s) => s.id),
      ]),
    ])
    event.preventDefault()
    return
  }
  if (laserPointerId === event.pointerId) {
    const point = localPoint(event)
    pointers.set(event.pointerId, { ...point, pointerType: event.pointerType })
    const samples = event.getCoalescedEvents?.()
    for (const sample of samples?.length ? samples : [event]) {
      traceLaser(screenToWorld(localPoint(sample), latestViewport()), sample.timeStamp)
    }
    event.preventDefault()
    return
  }
  if (textGesture?.pointerId === event.pointerId) {
    updateText(event)
    event.preventDefault()
    return
  }
  if (rectangleGesture?.pointerId === event.pointerId) {
    isShiftPressed.value = event.shiftKey
    latestGesturePoint.value = localPoint(event)
    autoPan(latestGesturePoint.value)
    updateRectangle(latestGesturePoint.value)
    event.preventDefault()
    return
  }
  if (lineGesture?.pointerId === event.pointerId) {
    isShiftPressed.value = event.shiftKey
    latestGesturePoint.value = localPoint(event)
    autoPan(latestGesturePoint.value)
    updateLine(latestGesturePoint.value)
    event.preventDefault()
    return
  }
  if (selectionGesture?.pointerId === event.pointerId) {
    isShiftPressed.value = event.shiftKey
    latestGesturePoint.value = localPoint(event)
    updateSelection(latestGesturePoint.value)
    if (!selectedShapes.value.some(isText)) {
      autoPan(latestGesturePoint.value)
    }
    event.preventDefault()
    return
  }
  if (lineSelectionGesture?.pointerId === event.pointerId) {
    isShiftPressed.value = event.shiftKey
    latestGesturePoint.value = localPoint(event)
    autoPan(latestGesturePoint.value)
    updateSelection(latestGesturePoint.value)
    event.preventDefault()
    return
  }
  if (props.activeTool === 'select') {
    const point = localPoint(event)
    updateSelectionHover(point)
    updateLinkHover(point)
  } else {
    linkHover.value = undefined
  }
  if (!pointers.has(event.pointerId)) return
  const point = localPoint(event)
  const previous = pointers.get(event.pointerId)!
  pointers.set(event.pointerId, { ...point, pointerType: previous.pointerType })
  event.preventDefault()

  if (pointers.size >= 2 && pinchStart) {
    drawing.unfollow()
    const [a, b] = [...pointers.values()]
    if (!a || !b) return
    const currentCentroid = centroid(a, b)
    const nextScale = pinchStart.viewport.scale * (distance(a, b) / pinchStart.distance)
    const zoomed = zoomAt(pinchStart.viewport, pinchStart.centroid, nextScale)
    queueViewport(
      {
        ...zoomed,
        translationX: zoomed.translationX + currentCentroid.x - pinchStart.centroid.x,
        translationY: zoomed.translationY + currentCentroid.y - pinchStart.centroid.y,
      },
      true,
    )
    return
  }

  if (singlePointerStart) {
    queueViewport({
      ...singlePointerStart.viewport,
      translationX: singlePointerStart.viewport.translationX + point.x - singlePointerStart.point.x,
      translationY: singlePointerStart.viewport.translationY + point.y - singlePointerStart.point.y,
    })
  }
}

function finishPointer(event: PointerEvent) {
  if (finishLasso(event)) return
  if (finishDraw(event)) return
  if (finishErase(event)) return
  if (finishCrop(event)) return
  if (
    !pinchStart &&
    (marqueeGesture ||
      rectangleGesture ||
      lineGesture ||
      textGesture ||
      selectionGesture ||
      lineSelectionGesture)
  )
    pointers.delete(event.pointerId)
  if (marqueeGesture?.pointerId === event.pointerId) {
    marqueeGesture = undefined
    marquee.value = undefined
    releasePointer(event.pointerId)
    return
  }
  if (laserPointerId === event.pointerId) {
    laserPointerId = undefined
    if (event.type === 'pointerup')
      traceLaser(screenToWorld(localPoint(event), latestViewport()), event.timeStamp)
    drawing.laser(null)
  }
  if (finishText(event)) return
  if (finishRectangle(event)) return
  if (finishLine(event)) return
  if (finishSelection(event)) return
  if (!pointers.has(event.pointerId)) return
  const wasPinching = pointers.size >= 2 || Boolean(pinchStart)
  const tapStart = singlePointerStart?.point
  pointers.delete(event.pointerId)
  releasePointer(event.pointerId)
  singlePointerStart = undefined
  pinchStart = undefined
  if (props.phone && !editable.value) noteViewerTap(event, tapStart, wasPinching)

  if (wasPinching && pointers.size > 0) awaitingTouchRelease.value = true
  if (pointers.size === 0) {
    awaitingTouchRelease.value = false
    isPanning.value = false
  }
}

function cancelPointer(event: PointerEvent) {
  if (event.type === 'lostpointercapture' && releasingPointer) return
  handleCancelPointer(event)
  drawing.settle()
}

function handleCancelPointer(event: PointerEvent) {
  if (cancellingGesture) return
  if (lassoGesture?.pointerId === event.pointerId) {
    cancelLasso()
    return
  }
  if (drawPointerId === event.pointerId || eraserPointerId === event.pointerId) {
    cancelGesture()
    return
  }
  if (cropGesture?.pointerId === event.pointerId) {
    cancelCrop()
    return
  }
  if (
    !pinchStart &&
    (marqueeGesture ||
      rectangleGesture ||
      lineGesture ||
      textGesture ||
      selectionGesture ||
      lineSelectionGesture)
  )
    pointers.delete(event.pointerId)
  if (marqueeGesture?.pointerId === event.pointerId) {
    cancelGesture()
    return
  }
  if (textGesture?.pointerId === event.pointerId) {
    textGesture = undefined
    pendingText.value = undefined
    releasePointer(event.pointerId)
    return
  }
  if (rectangleGesture?.pointerId === event.pointerId) {
    pendingRectangle.value = undefined
    rectangleGesture = undefined
    latestGesturePoint.value = undefined
    releasePointer(event.pointerId)
    return
  }
  if (lineGesture?.pointerId === event.pointerId) {
    pendingLine.value = undefined
    lineGesture = undefined
    latestGesturePoint.value = undefined
    clearSnapFeedback()
    releasePointer(event.pointerId)
    return
  }
  if (finishSelection(event, true)) return
  finishPointer(event)
}

function restoreGestureScene(scene: SceneSnapshot, frame?: RectangleShape) {
  replaceScene(scene)
  multiSelectionFrame.value = hasMultipleSelection.value
    ? (frame ??
      bounds(allShapes.value.filter((shape) => selectedShapeIds.value.includes(shape.id))))
    : undefined
}
function cancelGesture() {
  if (cancellingGesture) return
  cancellingGesture = true
  cancelLasso()
  cancelCrop()
  if (marqueeGesture) {
    setSelection(marqueeGesture.previous)
    releasePointer(marqueeGesture.pointerId)
  }
  marqueeGesture = undefined
  marquee.value = undefined
  laserPointerId = undefined
  laserTrail.value?.clear()
  drawing.laser(null)
  if (drawPointerId !== undefined) releasePointer(drawPointerId)
  if (eraserPointerId !== undefined) releasePointer(eraserPointerId)
  drawPointerId = undefined
  eraserPointerId = undefined
  pendingDraw.value = undefined
  eraserLastPoint = undefined
  eraserTrail.value?.clear()
  erasedShapeIds.value = []
  if (eraseOriginal) restoreGestureScene(eraseOriginal)
  eraseOriginal = undefined
  for (const id of pointers.keys()) {
    releasePointer(id)
  }
  if (rectangleGesture) releasePointer(rectangleGesture.pointerId)
  if (lineGesture) releasePointer(lineGesture.pointerId)
  if (selectionGesture) releasePointer(selectionGesture.pointerId)
  if (lineSelectionGesture) releasePointer(lineSelectionGesture.pointerId)
  if (textGesture) releasePointer(textGesture.pointerId)
  pointers.clear()
  pendingRectangle.value = undefined
  drawing.preview(null)
  rectangleGesture = undefined
  pendingLine.value = undefined
  drawing.preview(null)
  lineGesture = undefined
  gestureEdit.value = undefined
  pendingText.value = undefined
  textGesture = undefined
  if (selectionGesture)
    restoreGestureScene(
      selectionGesture.rollbackScene ?? selectionGesture.originalScene,
      selectionGesture.original,
    )
  selectionGesture = undefined
  if (lineSelectionGesture)
    restoreGestureScene(lineSelectionGesture.rollbackScene ?? lineSelectionGesture.originalScene)
  lineSelectionGesture = undefined
  isCurving.value = false
  isRotating.value = false
  clearSnapFeedback()
  singlePointerStart = undefined
  pinchStart = undefined
  awaitingTouchRelease.value = false
  isPanning.value = false
  isSpacePressed.value = false
  isShiftPressed.value = false
  latestGesturePoint.value = undefined
  cancellingGesture = false
  drawing.settle()
}

function onWheel(event: WheelEvent) {
  event.preventDefault()
  drawing.unfollow()
  const delta = normalizedWheelDelta(event)
  const current = latestViewport()
  if (event.ctrlKey || event.metaKey) {
    setZoom(current.scale * Math.exp(-delta.y * 0.002), localPoint(event))
    return
  }
  queueViewport({
    ...current,
    translationX: current.translationX - delta.x,
    translationY: current.translationY - delta.y,
  })
}

function normalizedWheelDelta(event: WheelEvent): Point {
  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) {
    return { x: event.deltaX * 16, y: event.deltaY * 16 }
  }
  if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
    return { x: event.deltaX * size.x, y: event.deltaY * size.y }
  }
  return { x: event.deltaX, y: event.deltaY }
}

function editableTarget(target: EventTarget | null): boolean {
  const element = target instanceof HTMLElement ? target : null
  return Boolean(
    element?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]'),
  )
}

function onKeyDown(event: KeyboardEvent) {
  const checkedEventTarget = event.target
  if (!(checkedEventTarget instanceof Element)) return
  if (!drawing.ownsKeyboard()) return

  if (!editable.value) {
    if (!drawingLoading.value && !editableTarget(event.target)) zoomKey(event)
    return
  }
  if (checkedEventTarget?.closest('button, a') && [' ', 'Enter', 'Tab'].includes(event.key)) return
  if (
    drawingLoading.value ||
    editableTarget(event.target) ||
    event.isComposing ||
    event.defaultPrevented
  )
    return
  modifiers.alt = event.altKey
  modifiers.bypass = event.ctrlKey || event.metaKey
  if (['Alt', 'Control', 'Meta'].includes(event.key)) refreshActiveGesture()
  if (event.key === 'Shift') {
    if (!isShiftPressed.value) {
      isShiftPressed.value = true
      refreshActiveGesture()
    }
    return
  }
  isShiftPressed.value = event.shiftKey
  const key = event.key.toLowerCase()
  if (event.key === 'Escape' && lassoGesture) {
    cancelLasso()
    event.preventDefault()
    return
  }
  if (event.key === 'Escape' && croppingImage.value) {
    cancelCrop()
    event.preventDefault()
    return
  }
  if ((event.ctrlKey || event.metaKey) && ['a', 'd'].includes(key)) {
    event.preventDefault()
    if (key === 'a') setSelection(allShapes.value.map((s) => s.id))
    else duplicateSelection()
    return
  }
  if (event.key === 'Tab' && event.target === root.value && allShapes.value.length) {
    const index = allShapes.value.findIndex((s) => s.id === selectedShapeIds.value.at(-1))
    const shape =
      allShapes.value[
        (index + (event.shiftKey ? -1 : 1) + allShapes.value.length) % allShapes.value.length
      ]!
    selectShape(shape)
    liveMessage.value = __('Selected {0}', [shapeLabel(shape)])
    event.preventDefault()
    return
  }
  if ((event.ctrlKey || event.metaKey) && key === 'z') {
    if (event.shiftKey) redoScene()
    else undoScene()
    event.preventDefault()
    return
  }
  if ((event.ctrlKey || event.metaKey) && key === 'y') {
    redoScene()
    event.preventDefault()
    return
  }
  if ((event.ctrlKey || event.metaKey) && ['c', 'v', 'x'].includes(key)) return
  if ((event.ctrlKey || event.metaKey) && key === 'g') {
    if (event.shiftKey) ungroupSelection()
    else groupSelectedShapes()
    event.preventDefault()
    return
  }
  if (
    event.key === 'Enter' &&
    props.activeTool === 'select' &&
    selectedRectangle.value &&
    isText(selectedRectangle.value)
  ) {
    event.preventDefault()
    editText(selectedRectangle.value)
    return
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && deleteSelectedShape()) {
    liveMessage.value = __('Selection deleted')
    event.preventDefault()
    return
  }
  const nudges = new Map<string, Point>(
    Object.entries({
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 },
    } satisfies Record<string, Point>),
  )
  const nudge = nudges.get(event.key)
  const distance = event.shiftKey ? 10 : 1
  if (nudge && moveSelectedShape(nudge.x * distance, nudge.y * distance)) {
    event.preventDefault()
    return
  }
  if (event.code === 'Space') {
    isSpacePressed.value = true
    event.preventDefault()
  } else if (zoomKey(event)) {
    return
  } else if (
    key === 'f' &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    propertyToolbarVisible.value
  ) {
    updatePropertyPopupOpen('color', true)
    event.preventDefault()
  } else if (event.key === 'Escape') {
    cancelGesture()
    clearSelection()
    enteredGroup.value = undefined
    root.value?.focus()
    emit('cancelTool')
  }
}

function zoomKey(event: KeyboardEvent): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing || event.defaultPrevented)
    return false
  if (event.key === '+' || event.key === '=') stepZoom(1)
  else if (event.key === '-') stepZoom(-1)
  else if (event.key === '0') resetZoom()
  else return false
  event.preventDefault()
  return true
}

function onDoubleClick(event: MouseEvent) {
  if (!editable.value) return
  if (
    props.activeTool !== 'select' ||
    textEditor.value ||
    isSpacePressed.value ||
    editableTarget(event.target)
  )
    return
  const point = localPoint(event)
  const worldPoint = screenToWorld(point, latestViewport())
  const hit = [...allShapes.value]
    .reverse()
    .find((shape) =>
      isLine(shape) ? containsLine(shape, point) : containsPoint(shape, worldPoint),
    )
  if (hit?.groupId && enteredGroup.value !== hit.groupId) {
    enteredGroup.value = hit.groupId
    selectShape(hit)
    return
  }
  if (hit && isLine(hit)) {
    selectShape(hit)
    event.preventDefault()
    return
  }
  if (hit && isImage(hit)) {
    selectShape(hit)
    void beginCrop()
    event.preventDefault()
    return
  }
  if (hit && isText(hit)) editText(hit)
  else if (hit) editLabel(hit)
  else
    startTextEditor({
      kind: 'text',
      text: '',
      x: worldPoint.x,
      y: worldPoint.y - 10,
      width: 16,
      height: 20,
      fontSize: armedTextStyle.fontSize,
      fontFamily: armedTextStyle.fontFamily,
      wrap: false,
    })
  event.preventDefault()
}

function onTextEditorKeyDown(event: KeyboardEvent) {
  event.stopPropagation()
  if (event.isComposing) return
  if (event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey)) {
    event.preventDefault()
    finishTextEditor()
    root.value?.focus({ preventScroll: true })
  }
}

function onKeyUp(event: KeyboardEvent) {
  modifiers.alt = event.altKey
  modifiers.bypass = event.ctrlKey || event.metaKey
  if (['Alt', 'Control', 'Meta'].includes(event.key)) refreshActiveGesture()
  if (event.code === 'Space') isSpacePressed.value = false
  if (event.key === 'Shift' && isShiftPressed.value) {
    isShiftPressed.value = false
    refreshActiveGesture()
  }
}

function onResize(width: number, height: number) {
  const nextSize = { x: width, y: height }
  applyViewport(resizeAroundCenter(viewport, size, nextSize))
  Object.assign(size, nextSize)
}

function recoverBeforeExit() {
  finishTextEditor()
  cancelGesture()
  void drawing.flush()
}

function settleAfterPointer() {
  queueMicrotask(() => drawing.settle())
}

let pointerOnScreen: Point | null = null
function pointAt(event: PointerEvent) {
  pointerOnScreen = localPoint(event)
  drawing.pointAt(screenToWorld(pointerOnScreen, latestViewport()))
}

function onVisibilityChange() {
  if (document.hidden) recoverBeforeExit()
}

watch(
  () => props.activeTool,
  (tool, previous) => {
    if (tool !== 'select') linkHover.value = undefined
    if (tool !== previous && (drawPointerId !== undefined || eraserPointerId !== undefined))
      cancelGesture()
    if (tool !== previous && lassoGesture) cancelLasso()
    if (tool !== 'laser' && previous !== 'laser') return
    cancelGesture()
    if (tool === 'laser') {
      finishTextEditor()
      clearSelection()
      hoveredSelectionHandle.value = undefined
      isMoveReady.value = false
      isHoveringSelectedShape.value = false
    }
  },
)

watch(editable, (value) => {
  if (!value) {
    const text = textEditor.value?.text
    if (text?.trim()) {
      toast.warning(__('You can no longer edit this drawing, so your text was not added.'), {
        duration: Number.POSITIVE_INFINITY,
        action: {
          label: __('Copy text'),
          onClick: () => void navigator.clipboard.writeText(text).catch(() => {}),
        },
      })
    }
    textEditor.value = undefined
    cancelGesture()
    clearSelection()
  }
})

let detachDrawing = () => {}

onMounted(async () => {
  document.addEventListener('keydown', onKeyDown)
  document.addEventListener('copy', onClipboard)
  document.addEventListener('cut', onClipboard)
  document.addEventListener('paste', onClipboard)
  window.addEventListener('pointerup', settleAfterPointer)
  detachDrawing = drawing.attach({
    scene: () => sceneWithTextDraft(),
    show: showScene,
    isBusy: () =>
      pointers.size > 0 ||
      !!textEditor.value ||
      !!cropGesture ||
      !!selectionGesture ||
      !!lineSelectionGesture ||
      !!rectangleGesture ||
      !!lineGesture ||
      !!marqueeGesture ||
      !!textGesture ||
      !!lassoGesture ||
      drawPointerId !== undefined ||
      eraserPointerId !== undefined,
  })
  await nextTick()
  if (!root.value) return
  const bounds = root.value.getBoundingClientRect()
  onResize(bounds.width, bounds.height)
  resizeObserver = new ResizeObserver(([entry]) => {
    if (entry) onResize(entry.contentRect.width, entry.contentRect.height)
  })
  resizeObserver.observe(root.value)
  window.addEventListener('blur', cancelGesture)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('pagehide', recoverBeforeExit)
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onBeforeUnmount(() => {
  clearTimeout(peerEditTimer)
  document.removeEventListener('keydown', onKeyDown)
  document.removeEventListener('copy', onClipboard)
  document.removeEventListener('cut', onClipboard)
  document.removeEventListener('paste', onClipboard)
  window.removeEventListener('pointerup', settleAfterPointer)
  drawing.preview(null)
  detachDrawing()
  resizeObserver?.disconnect()
  window.removeEventListener('blur', cancelGesture)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('pagehide', recoverBeforeExit)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  window.clearTimeout(announceTimer)
  endNudgeRun()
  if (viewportFrame !== undefined) window.cancelAnimationFrame(viewportFrame)
})
</script>

<template>
  <section
    ref="root"
    class="infinite-canvas"
    :class="cursorClass"
    :style="rotationCursorStyle"
    tabindex="0"
    role="application"
    :aria-label="__('Drawing canvas, {0} objects selected', [String(selectionCount)])"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="finishPointer"
    @pointercancel="cancelPointer"
    @lostpointercapture="cancelPointer"
    @pointerleave="onPointerLeave"
    @dblclick="onDoubleClick"
    @wheel="onWheel"
    @dragover="onDragOver"
    @drop="onDrop"
  >
    <input
      ref="fileInput"
      class="image-input"
      type="file"
      accept="image/png,image/jpeg,image/gif,image/webp"
      @change="onImageInput"
    />
    <div v-if="!shown" class="canvas-loading" role="status" :aria-label="__('Opening drawing')">
      <LoadingIndicator class="size-5 text-ink-gray-5" />
    </div>
    <div v-if="showsEmptyHint" class="canvas-empty-hint" data-empty-hint>
      <span class="lucide-shapes size-6 text-ink-gray-4" aria-hidden="true" />
      <p class="text-base text-ink-gray-5">{{ __('Pick a tool above to start drawing') }}</p>
      <p class="text-p-sm text-ink-gray-5">
        {{ __('Or press R for a rectangle, T for text, P to draw freely') }}
      </p>
    </div>
    <svg
      class="canvas-surface"
      :class="{ 'is-hidden': !shown }"
      width="100%"
      height="100%"
      role="listbox"
      :aria-label="
        __('Drawing objects, {0} of {1} selected', [
          String(selectionCount),
          String(allShapes.length),
        ])
      "
      aria-multiselectable="true"
    >
      <defs>
        <pattern
          id="sparse-dot-pattern"
          patternUnits="userSpaceOnUse"
          :x="patternX"
          :y="patternY"
          :width="spacing"
          :height="spacing"
        >
          <circle cx="0" cy="0" r="1" class="guide-dot" />
        </pattern>
        <clipPath
          v-for="image in rectangles.filter(isImage)"
          :id="`image-clip-${image.id}`"
          :key="`image-clip-${image.id}`"
          clipPathUnits="userSpaceOnUse"
        >
          <rect
            :x="image.x"
            :y="image.y"
            :width="image.width"
            :height="image.height"
            :rx="image.cornerRadius"
            :ry="image.cornerRadius"
          />
        </clipPath>
      </defs>
      <rect width="100%" height="100%" fill="url(#sparse-dot-pattern)" />
      <g
        :transform="`translate(${viewport.translationX} ${viewport.translationY}) scale(${viewport.scale})`"
      >
        <CanvasShapes
          :shapes="drawnShapes"
          :total="allShapes.length"
          :selected="selectedIdSet"
          :erasing="erasedIdSet"
          :editing-id="textEditor?.shapeId"
          :dark="resolvedMode === 'dark'"
          :scale="viewport.scale"
          :shape-of="shownShapeOf"
        />
        <path
          v-if="pendingRectangle && isDiamond(pendingRectangle)"
          :d="diamondPath(pendingRectangle)"
          class="drawn-diamond is-pending"
        />
        <rect
          v-if="pendingRectangle && !isEllipse(pendingRectangle) && !isDiamond(pendingRectangle)"
          :x="pendingRectangle.x"
          :y="pendingRectangle.y"
          :width="pendingRectangle.width"
          :height="pendingRectangle.height"
          :rx="pendingRectangle.cornerRadius"
          :ry="pendingRectangle.cornerRadius"
          class="drawn-rectangle is-pending"
        />
        <ellipse
          v-if="pendingRectangle && isEllipse(pendingRectangle)"
          :cx="pendingRectangle.x + pendingRectangle.width / 2"
          :cy="pendingRectangle.y + pendingRectangle.height / 2"
          :rx="pendingRectangle.width / 2"
          :ry="pendingRectangle.height / 2"
          class="drawn-ellipse is-pending"
        />
        <ArrowShape
          v-if="pendingLine?.kind === 'arrow'"
          :shape="drawnLine(pendingLine, bindableById, viewport.scale)"
          :gradient-id="`canvas-arrow-${pendingLine.id}`"
          :scale="viewport.scale"
          :opacity="pendingLine.opacity ?? 1"
        />
        <path
          v-else-if="pendingLine"
          :d="linePath(drawnLine(pendingLine, bindableById, viewport.scale))"
          class="drawn-line is-pending"
        />
        <path
          v-if="pendingDraw"
          :d="freeDrawPath(pendingDraw)"
          class="free-draw"
          :style="shapeStyle(pendingDraw, resolvedMode === 'dark')"
        />
        <rect
          v-if="pendingText"
          :x="pendingText.x"
          :y="pendingText.y"
          :width="pendingText.width"
          :height="pendingText.height"
          class="text-box-preview"
        />
        <SnapGuides
          :alignment-guides="alignmentGuides"
          :spacing-markers="spacingMarkers"
          :end-snap="endSnap"
          :scale="viewport.scale"
        />
        <g
          v-for="target in bindHighlights"
          :key="`attach-${target.id}`"
          class="attach-highlight"
          data-testid="attach-highlight"
          :transform="`rotate(${target.rotation} ${target.x + target.width / 2} ${target.y + target.height / 2})`"
        >
          <ellipse
            v-if="isEllipse(target)"
            :cx="target.x + target.width / 2"
            :cy="target.y + target.height / 2"
            :rx="target.width / 2"
            :ry="target.height / 2"
          />
          <path v-else-if="isDiamond(target)" :d="diamondPath(target)" />
          <rect
            v-else
            :x="target.x"
            :y="target.y"
            :width="target.width"
            :height="target.height"
            :rx="target.cornerRadius"
            :ry="target.cornerRadius"
          />
        </g>
        <g
          v-if="croppingImage && cropFrame"
          class="crop-overlay"
          :transform="`rotate(${croppingImage.rotation} ${croppingImage.x + croppingImage.width / 2} ${croppingImage.y + croppingImage.height / 2})`"
        >
          <image
            :x="cropSourceBounds(croppingImage).x"
            :y="cropSourceBounds(croppingImage).y"
            :width="cropSourceBounds(croppingImage).width"
            :height="cropSourceBounds(croppingImage).height"
            :href="drawing.pictureUrl(croppingImage.src)"
            preserveAspectRatio="none"
            class="crop-image-preview"
          />
          <path :d="cropMaskPath(croppingImage, cropFrame)" fill-rule="evenodd" class="crop-mask" />
          <rect
            :x="cropFrame.x"
            :y="cropFrame.y"
            :width="cropFrame.width"
            :height="cropFrame.height"
            class="crop-frame"
          />
        </g>
        <g v-if="selectedLine && !hasMultipleSelection" class="selection-overlay">
          <path :d="linePath(selectedLine)" class="selection-line" />
          <circle
            :cx="selectedLine.start.x"
            :cy="selectedLine.start.y"
            :r="3 / viewport.scale"
            class="selection-handle"
          />
          <circle
            :cx="selectedLine.end.x"
            :cy="selectedLine.end.y"
            :r="3 / viewport.scale"
            class="selection-handle"
          />
          <circle
            :cx="lineControlPoint(selectedLine).x"
            :cy="lineControlPoint(selectedLine).y"
            :r="(hoveredSelectionHandle === 'line-curve' ? 4 : 3) / viewport.scale"
            class="curve-handle"
          />
        </g>
        <g
          v-if="selectionFrame && selectionCorners && selectionEdges"
          class="selection-overlay"
          :class="{
            'is-text-selection': isTextSelected,
            'is-multiple-selection': hasMultipleSelection,
          }"
        >
          <rect
            v-for="item in selectionItemFrames"
            :key="`selection-item-${item.id}`"
            :x="item.x"
            :y="item.y"
            :width="item.width"
            :height="item.height"
            :transform="`rotate(${item.rotation} ${item.x + item.width / 2} ${item.y + item.height / 2})`"
            class="selection-item-outline"
          />
          <rect
            :x="selectionFrame.x"
            :y="selectionFrame.y"
            :width="selectionFrame.width"
            :height="selectionFrame.height"
            :transform="`rotate(${selectionFrame.rotation} ${selectionFrame.x + selectionFrame.width / 2} ${selectionFrame.y + selectionFrame.height / 2})`"
            class="selection-outline"
          />
          <circle
            v-for="(corner, name) in selectionCorners"
            v-show="!selectedLine || hasMultipleSelection"
            :key="name"
            :cx="corner.x"
            :cy="corner.y"
            :r="(hoveredSelectionHandle === name ? 4 : 3) / viewport.scale"
            class="selection-handle"
            :class="{ 'is-highlighted': hoveredSelectionHandle === name }"
          />
          <template v-if="(!selectedLine || hasMultipleSelection) && isTextSelected">
            <rect
              v-for="edge in [selectionEdges.east, selectionEdges.west]"
              :key="`${edge.x}-${edge.y}`"
              :x="edge.x - 2 / viewport.scale"
              :y="edge.y - 4 / viewport.scale"
              :width="4 / viewport.scale"
              :height="8 / viewport.scale"
              :rx="2 / viewport.scale"
              :transform="`rotate(${selectionFrame.rotation} ${edge.x} ${edge.y})`"
              class="selection-handle"
            />
          </template>
          <template v-else-if="!selectedLine || hasMultipleSelection">
            <circle
              v-for="(edge, name) in selectionEdges"
              :key="name"
              :cx="edge.x"
              :cy="edge.y"
              :r="(hoveredSelectionHandle === name ? 4 : 3) / viewport.scale"
              class="selection-handle"
              :class="{ 'is-highlighted': hoveredSelectionHandle === name }"
            />
          </template>
          <circle
            v-for="(curve, name) in visibleCurveHandles"
            v-show="(!selectedLine || hasMultipleSelection) && showCurveControls"
            :key="`curve-${name}`"
            :cx="curve.x"
            :cy="curve.y"
            :r="curveHandleRadius"
            class="curve-handle"
          />
        </g>
        <rect
          v-if="marquee"
          :x="marquee.x"
          :y="marquee.y"
          :width="marquee.width"
          :height="marquee.height"
          class="selection-marquee"
        />
        <template v-if="lassoOutline.length > 1">
          <path
            :d="lassoPathData(lassoOutline)"
            class="lasso-outline lasso-outline--background"
            aria-hidden="true"
          />
          <path
            :d="lassoPathData(lassoOutline)"
            class="lasso-outline lasso-outline--foreground"
            aria-hidden="true"
          />
        </template>
        <PeerPointers
          :peers="peers"
          :shapes="shownShapes"
          :scale="viewport.scale"
          :paint-color="displayColor"
        />
        <LaserTrail ref="laserTrail" :scale="viewport.scale" />
        <LaserTrail
          ref="eraserTrail"
          :scale="viewport.scale"
          color="var(--draw-eraser-trail)"
          :radius="2.5"
          :duration="200"
        />
      </g>
    </svg>

    <div
      v-if="linkHover"
      class="link-hover-tooltip"
      role="tooltip"
      :style="{ left: `${linkHover.point.x}px`, top: `${linkHover.point.y - 12}px` }"
    >
      {{ linkHover.link }}
    </div>
    <p v-if="croppingImage" class="crop-hint">{{ __('Drag to crop · Esc to cancel') }}</p>

    <textarea
      v-if="textEditor"
      ref="textArea"
      v-model="textEditor.text"
      class="text-editor canvas-text-input"
      :class="{
        'is-label-editor': textEditor.kind === 'label',
        'is-wrapped-editor': textEditor.wrap,
      }"
      :style="textEditorStyle"
      :wrap="textEditor.wrap ? 'soft' : 'off'"
      :aria-label="__('Text editor')"
      spellcheck="false"
      rows="1"
      @pointerdown.stop
      @pointermove.stop
      @pointerup.stop
      @dblclick.stop
      @blur="finishTextEditor($event)"
      @input="updateTextEditor"
      @keydown="onTextEditorKeyDown"
    />

    <div
      v-if="propertyToolbarVisible"
      class="property-toolbar"
      role="toolbar"
      :aria-label="__('Property bar')"
      @pointerdown.capture="beginPropertyToolbarInteraction"
      @pointerdown.stop
      @click.capture="endPropertyToolbarInteraction"
      @dblclick.stop
    >
      <div class="property-color-group">
        <ShapeColorPicker
          :color="activePropertyColor"
          :secondary-color="activePropertyBorderColor"
          :stroke-width="activePropertyStrokeWidth"
          :stroke-style="activePropertyStrokeStyle"
          :show-border-options="
            props.activeTool === 'draw' ||
            (!selectedLabel && Boolean(selectedShapes.length && !selectedTextShapes.length))
          "
          :show-stroke-style-options="
            props.activeTool === 'draw' ||
            !selectedShapes.some((shape) => isLine(shape) && shape.kind === 'arrow')
          "
          :target="propertyColorTarget"
          mode="property-object"
          :property-kind="props.activeTool === 'draw' ? 'shape' : propertyColorKind"
          :open="propertyPopupOpen === 'color'"
          :label="__('Custom color')"
          @select="applyCustomPropertyColor"
          @style="applyCustomPropertyStyle"
          @update:open="updatePropertyPopupOpen('color', $event)"
        />
        <template v-if="usesSolidColorPalette">
          <Tooltip v-for="color in solidColors" :key="color.color" :text="color.label" side="top">
            <Button
              class="property-color property-color--solid"
              size="xs"
              variant="ghost"
              theme="gray"
              :label="color.label"
              :aria-pressed="
                props.activeTool === 'draw'
                  ? drawStyle.stroke === color.color
                  : activePropertyColor === color.color
              "
              :class="{
                selected:
                  props.activeTool === 'draw'
                    ? drawStyle.stroke === color.color
                    : activePropertyColor === color.color,
              }"
              :style="{ '--property-color': displayColor(color.color) }"
              @click="applySolidColor(color.color)"
            />
          </Tooltip>
        </template>
        <template v-else>
          <Tooltip v-for="color in objectColors" :key="color.label" :text="color.label" side="top">
            <Button
              class="property-color property-color--object"
              size="xs"
              variant="ghost"
              theme="gray"
              :label="__('{0} fill and border', [String(color.label)])"
              :aria-pressed="
                props.activeTool === 'draw'
                  ? drawStyle.stroke === color.border && drawStyle.fill === color.fill
                  : activePropertyColor === color.fill
              "
              :class="{
                selected:
                  props.activeTool === 'draw'
                    ? drawStyle.stroke === color.border && drawStyle.fill === color.fill
                    : activePropertyColor === color.fill,
              }"
              :style="{
                '--property-fill': displayColor(color.fill, 'fill'),
                '--property-border': displayColor(color.border),
              }"
              @click="applyObjectColor(color)"
            />
          </Tooltip>
        </template>
      </div>
      <Select
        :model-value="propertyTextStyle.fontFamily"
        :options="fontOptions"
        :open="propertyPopupOpen === 'font'"
        variant="outline"
        size="sm"
        class="property-text-control property-text-control--font"
        :aria-label="__('Font family')"
        :disabled="!textPropertyControlsEnabled"
        @update:open="updatePropertyPopupOpen('font', $event)"
        @update:model-value="updatePropertyTextStyle({ fontFamily: $event as TextFontFamily })"
      />
      <TextInput
        v-if="propertyFontSizeEditing"
        ref="propertyFontSizeInput"
        :model-value="propertyFontSizeDraft"
        type="text"
        inputmode="numeric"
        pattern="[0-9]{1,3}"
        maxlength="3"
        variant="outline"
        size="sm"
        class="property-text-control property-text-control--size"
        :aria-label="__('Font size')"
        :disabled="!textPropertyControlsEnabled"
        @update:model-value="updatePropertyFontSizeDraft"
        @keydown.enter.prevent="commitPropertyFontSizeEdit"
        @keydown.esc.prevent="cancelPropertyFontSizeEdit"
        @blur="commitPropertyFontSizeEdit"
      />
      <Select
        v-else
        :model-value="propertyFontSize"
        :options="propertyFontSizeOptions"
        :open="propertyPopupOpen === 'size'"
        variant="outline"
        size="sm"
        class="property-text-control property-text-control--size"
        :aria-label="__('Font size')"
        :disabled="!textPropertyControlsEnabled"
        @update:open="updatePropertyPopupOpen('size', $event)"
        @update:model-value="updatePropertyTextStyle({ fontSize: $event as number })"
      >
        <template #trigger>
          <span class="flex min-w-0 flex-1 items-center justify-between gap-1">
            <span
              class="min-w-0 truncate"
              @pointerdown.stop
              @pointerup.stop="handlePropertyFontSizePointerUp"
              @click.stop
              @dblclick.stop.prevent="beginPropertyFontSizeEdit"
              >{{ propertyFontSize }}</span
            >
            <span class="lucide-chevron-down property-size-chevron" aria-hidden="true" />
          </span>
        </template>
      </Select>
      <Tooltip text="Bold"
        ><Button
          class="property-tool"
          size="sm"
          variant="ghost"
          theme="gray"
          :label="__('Bold')"
          :data-state="
            textPropertyControlsEnabled && propertyTextStyle.fontWeight >= 600
              ? 'active'
              : undefined
          "
          :aria-pressed="propertyTextStyle.fontWeight >= 600"
          :disabled="!textPropertyControlsEnabled"
          @click="
            updatePropertyTextStyle({ fontWeight: propertyTextStyle.fontWeight >= 600 ? 400 : 600 })
          "
          ><span class="lucide-bold property-tool-icon" aria-hidden="true" /></Button
      ></Tooltip>
      <Tooltip text="Italic"
        ><Button
          class="property-tool"
          size="sm"
          variant="ghost"
          theme="gray"
          :label="__('Italic')"
          :data-state="
            textPropertyControlsEnabled && propertyTextStyle.fontStyle === 'italic'
              ? 'active'
              : undefined
          "
          :aria-pressed="propertyTextStyle.fontStyle === 'italic'"
          :disabled="!textPropertyControlsEnabled"
          @click="
            updatePropertyTextStyle({
              fontStyle: propertyTextStyle.fontStyle === 'italic' ? 'normal' : 'italic',
            })
          "
          ><span class="lucide-italic property-tool-icon" aria-hidden="true" /></Button
      ></Tooltip>
      <Tooltip text="Underline"
        ><Button
          class="property-tool"
          size="sm"
          variant="ghost"
          theme="gray"
          :label="__('Underline')"
          :data-state="
            textPropertyControlsEnabled && propertyTextStyle.textDecoration === 'underline'
              ? 'active'
              : undefined
          "
          :aria-pressed="propertyTextStyle.textDecoration === 'underline'"
          :disabled="!textPropertyControlsEnabled"
          @click="
            updatePropertyTextStyle({
              textDecoration:
                propertyTextStyle.textDecoration === 'underline' ? 'none' : 'underline',
            })
          "
          ><span class="lucide-underline property-tool-icon" aria-hidden="true" /></Button
      ></Tooltip>
      <Tooltip :text="propertyTextAlignOption.label"
        ><Button
          class="property-tool"
          size="sm"
          variant="ghost"
          theme="gray"
          :label="__('Text alignment')"
          :aria-label="propertyTextAlignOption.label"
          :disabled="!textPropertyControlsEnabled"
          @click="cyclePropertyTextAlign"
          ><span
            :class="propertyTextAlignOption.icon"
            class="property-tool-icon"
            aria-hidden="true" /></Button
      ></Tooltip>
      <Tooltip text="Bring forward"
        ><Button
          class="property-tool"
          size="sm"
          variant="ghost"
          theme="gray"
          :label="__('Bring forward')"
          :disabled="!selectedShapes.length || !layerActions.forward"
          @click="reorderSelectedShapes('forward')"
          ><span class="lucide-chevron-up property-tool-icon" aria-hidden="true" /></Button
      ></Tooltip>
      <Tooltip text="Send backward"
        ><Button
          class="property-tool"
          size="sm"
          variant="ghost"
          theme="gray"
          :label="__('Send backward')"
          :disabled="!selectedShapes.length || !layerActions.backward"
          @click="reorderSelectedShapes('backward')"
          ><span class="lucide-chevron-down property-tool-icon" aria-hidden="true" /></Button
      ></Tooltip>
    </div>
    <div
      v-if="!phone"
      class="history-controls"
      role="group"
      :aria-label="__('History controls')"
      @pointerdown.stop
      @dblclick.stop
    >
      <Tooltip text="Undo" side="top">
        <Button
          size="md"
          variant="ghost"
          theme="gray"
          :label="__('Undo')"
          :disabled="!editable || !canUndo"
          @click="undoScene"
        >
          <span class="lucide-undo-2 history-control-icon" aria-hidden="true" />
        </Button>
      </Tooltip>
      <Tooltip text="Redo" side="top">
        <Button
          size="md"
          variant="ghost"
          theme="gray"
          :label="__('Redo')"
          :disabled="!editable || !canRedo"
          @click="redoScene"
        >
          <span class="lucide-redo-2 history-control-icon" aria-hidden="true" />
        </Button>
      </Tooltip>
    </div>
    <div
      class="viewport-panel"
      :class="{ 'is-hidden': !shown }"
      @pointerdown.stop
      @pointermove.stop
      @pointerup.stop
      @pointercancel.stop
      @dblclick.stop
    >
      <CanvasMinimap
        :shapes="allShapes"
        :viewport="viewport"
        :canvas-size="size"
        @pan-to="navigateFromMinimap"
      />
      <div class="viewport-controls" role="group" :aria-label="__('Canvas zoom controls')">
        <TooltipProvider>
          <Tooltip text="Zoom out">
            <Button
              size="md"
              variant="ghost"
              theme="gray"
              :label="__('Zoom out')"
              :disabled="viewport.scale <= MIN_SCALE"
              @click="stepZoom(-1)"
            >
              <span class="lucide-minus viewport-control-icon" aria-hidden="true" />
            </Button>
          </Tooltip>
          <Tooltip text="Reset zoom to 100%">
            <Button
              class="zoom-reset"
              size="md"
              variant="ghost"
              theme="gray"
              :label="__('Reset zoom to 100%')"
              @click="resetZoom"
            >
              <span class="zoom-label">{{ zoomLabel }}</span>
            </Button>
          </Tooltip>
          <Tooltip text="Zoom in">
            <Button
              size="md"
              variant="ghost"
              theme="gray"
              :label="__('Zoom in')"
              :disabled="viewport.scale >= MAX_SCALE"
              @click="stepZoom(1)"
            >
              <span class="lucide-plus viewport-control-icon" aria-hidden="true" />
            </Button>
          </Tooltip>
        </TooltipProvider>
      </div>
    </div>

    <p v-if="liveMessage.startsWith('Clipboard')" class="command-feedback">{{ liveMessage }}</p>
    <p class="sr-only" aria-live="polite" aria-atomic="true">{{ liveMessage }}</p>
  </section>
</template>

<style scoped>
.command-feedback {
  position: absolute;
  @apply left-4 bottom-17;
  max-width: min(440px, calc(100% - 32px));
  @apply py-2.5 px-3 rounded-4;
  background: var(--surface-elevation-2);
  color: var(--ink-gray-9);
  @apply text-sm;
  box-shadow:
    inset 0 0 0 1px var(--outline-elevation-2),
    var(--elevation-sm);
  pointer-events: none;
}
.property-toolbar {
  position: absolute;
  display: flex;
  align-items: center;
  @apply gap-1.5;
  right: auto;
  @apply bottom-4;
  left: 50%;
  z-index: 1;
  width: max-content;
  max-width: calc(100% - 32px);
  @apply h-9 p-1;
  overflow-x: auto;
  scrollbar-width: none;
  white-space: nowrap;
  transform: translateX(-50%);
  @apply rounded-5;
  background: var(--surface-elevation-2);
  color: var(--ink-gray-8);
  box-shadow:
    inset 0 0 0 1px var(--outline-elevation-2),
    var(--elevation-sm);
  pointer-events: none;
}
.property-toolbar::-webkit-scrollbar {
  display: none;
}
.property-toolbar :deep(button) {
  pointer-events: auto;
}
.property-toolbar :deep(.property-text-control--size input) {
  @apply h-7 min-h-7 py-0 px-1.5;
  text-align: center;
  pointer-events: auto;
}
.property-size-chevron {
  @apply size-3;
  flex: 0 0 auto;
}
.property-color-group {
  display: flex;
  align-items: center;
  @apply gap-1.5;
  flex: 0 0 auto;
}
.property-color {
  @apply !size-7 py-0 px-1.5 !rounded-3;
}
.property-color :deep(.truncate) {
  display: none;
}
.property-color--object {
  border: 2px solid var(--property-border) !important;
  background: var(--property-fill) !important;
}
.property-color--solid {
  background: var(--property-color) !important;
  box-shadow: inset 0 0 0 1px var(--outline-gray-3);
}
.property-color[aria-pressed='true'] {
  outline: 2px solid var(--ink-gray-9);
  outline-offset: 2px;
}
.property-toolbar :deep(.property-tool) {
  @apply size-7 min-w-7 p-0 rounded-3;
}
.property-toolbar :deep(.property-tool-icon) {
  @apply size-4;
  flex: 0 0 auto;
}
.property-toolbar :deep(.property-tool[data-state='active']) {
  box-shadow: inset 0 0 0 1px var(--outline-gray-3);
}
.property-toolbar :deep(.property-text-control) {
  flex: 0 0 auto;
  min-width: 0;
}
.property-toolbar :deep(.property-text-control--font) {
  @apply w-29;
}
.property-toolbar :deep(.property-text-control--size) {
  flex: 0 0 60px;
  @apply w-15 min-w-15 max-w-15;
}
.property-text-control :deep(button) {
  @apply h-7 min-h-7 py-0 px-2;
}
:global(
  body:has(.property-text-control--font[data-state='open']):not(
      :has(.property-text-control--size[data-state='open'])
    )
    > div:has(> [data-slot='content'][role='listbox']):not(
      :has(~ div [data-slot='content'][role='listbox'])
    )
),
:global(
  body:has(.property-text-control--font[data-state='open']):has(
      .property-text-control--size[data-state='open']
    )
    > div:has(> [data-slot='content'][role='listbox']):has(
      ~ div [data-slot='content'][role='listbox']
    )
) {
  @apply !w-29;
  min-width: 0 !important;
}
:global(
  body:has(.property-text-control--font[data-state='open']):not(
      :has(.property-text-control--size[data-state='open'])
    )
    > div:has(> [data-slot='content'][role='listbox']):not(
      :has(~ div [data-slot='content'][role='listbox'])
    )
    [data-slot='content'][role='listbox']
),
:global(
  body:has(.property-text-control--font[data-state='open']):has(
      .property-text-control--size[data-state='open']
    )
    > div:has(> [data-slot='content'][role='listbox']):has(
      ~ div [data-slot='content'][role='listbox']
    )
    [data-slot='content'][role='listbox']
) {
  @apply !w-29 min-w-29 max-w-29;
}
:global(
  body:has(.property-text-control--size[data-state='open'])
    > div:has(> [data-slot='content'][role='listbox']):not(
      :has(~ div [data-slot='content'][role='listbox'])
    )
) {
  @apply !w-15;
  min-width: 0 !important;
}
:global(
  body:has(.property-text-control--size[data-state='open'])
    > div:has(> [data-slot='content'][role='listbox']):not(
      :has(~ div [data-slot='content'][role='listbox'])
    )
    [data-slot='content'][role='listbox']
) {
  @apply !w-15 min-w-15 max-w-15;
}
:global(
  body:has(.property-text-control--font[data-state='open'])
    > div:has(> [data-slot='content'][role='listbox'])
),
:global(
  body:has(.property-text-control--size[data-state='open'])
    > div:has(> [data-slot='content'][role='listbox'])
) {
  @apply !bottom-12.5;
  height: auto !important;
  min-height: 0 !important;
  max-height: calc(100vh - 72px) !important;
}
:global(
  body:has(.property-text-control--size[data-state='open'])
    > div:has(> [data-slot='content'][role='listbox']):not(
      :has(~ div [data-slot='content'][role='listbox'])
    )
    [data-slot='content'][role='listbox']
    .lucide-check
) {
  display: none;
}
@container draw-canvas (max-width: 760px) {
  .property-toolbar {
    @apply right-4 bottom-16 left-4;
    width: auto;
    transform: none;
  }
  .property-toolbar :deep(.property-text-control--font) {
    @apply w-26;
  }
}
@media (max-width: 600px) {
  :global(
    body:has(.property-text-control--font[data-state='open'])
      > div:has(> [data-slot='content'][role='listbox'])
  ),
  :global(
    body:has(.property-text-control--size[data-state='open'])
      > div:has(> [data-slot='content'][role='listbox'])
  ) {
    bottom: 98px !important;
  }
}
.history-controls {
  position: absolute;
  @apply right-4 bottom-4;
  z-index: 1;
  display: flex;
  align-items: center;
  @apply gap-1 h-9 p-1 rounded-5;
  background: var(--surface-elevation-2);
  color: var(--ink-gray-8);
  box-shadow:
    inset 0 0 0 1px var(--outline-elevation-2),
    var(--elevation-sm);
}

.history-controls :deep(button) {
  @apply size-7 min-w-7 p-0 rounded-3;
}

.history-control-icon {
  @apply size-4;
  stroke-width: 1.5;
}

.infinite-canvas {
  --draw-paper: var(--surface-base);
  --draw-ink: var(--ink-gray-9);
  --selection-blue: var(--ink-blue-5);
  --draw-eraser-trail: color-mix(in srgb, var(--draw-ink) 22%, transparent);

  container: draw-canvas / inline-size;
  position: relative;
  z-index: 0;
  width: 100%;
  height: 100%;
  overflow: hidden;
  touch-action: none;
  outline: none;
  background: var(--surface-base);
  cursor: default;
  user-select: none;
}

.canvas-loading {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.canvas-empty-hint {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  @apply gap-2 px-6;
  text-align: center;
  pointer-events: none;
}

.canvas-surface.is-hidden,
.viewport-panel.is-hidden {
  visibility: hidden;
}

.infinite-canvas.is-pan-ready {
  cursor: grab;
}

.infinite-canvas.is-panning {
  cursor: grabbing;
}

.infinite-canvas.is-drawing-shape {
  cursor: crosshair;
}

.infinite-canvas.is-text-ready {
  cursor: crosshair;
}

.infinite-canvas.is-rotation-ready {
  cursor: grab;
}

.infinite-canvas.is-rotating {
  cursor: grabbing;
}

.infinite-canvas.is-curve-ready {
  cursor: grab;
}

.infinite-canvas.is-curving {
  cursor: grabbing;
}

.infinite-canvas.is-move-ready {
  cursor: move;
}

.infinite-canvas.is-resize-ns {
  cursor: ns-resize;
}

.infinite-canvas.is-resize-ew {
  cursor: ew-resize;
}

.infinite-canvas.is-resize-nwse {
  cursor: nwse-resize;
}

.infinite-canvas.is-resize-nesw {
  cursor: nesw-resize;
}

.infinite-canvas.is-laser-ready {
  cursor:
    url('../assets/laser-pointer.svg') 2 2,
    crosshair;
}

:global(:root[data-theme='dark'] .infinite-canvas.is-laser-ready) {
  cursor:
    url('../assets/laser-pointer-white.svg') 2 2,
    crosshair;
}

.infinite-canvas.is-lasso-ready {
  cursor: crosshair;
}

.canvas-surface {
  position: absolute;
  inset: 0;
  display: block;
  background: var(--draw-paper);
  pointer-events: none;
}

.image-input {
  display: none;
}

.link-hover-tooltip {
  position: absolute;
  z-index: 3;
  max-width: min(280px, calc(100% - 32px));
  @apply py-1.5 px-2.5;
  overflow: hidden;
  @apply rounded-4;
  background: var(--surface-gray-10);
  color: var(--ink-base);
  @apply text-sm;
  font-weight: 600;
  @apply leading-5;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
  pointer-events: none;
  transform: translate(-50%, -100%);
}
.link-hover-tooltip::after {
  position: absolute;
  bottom: -5px;
  left: 50%;
  @apply size-2.5;
  background: var(--surface-gray-10);
  content: '';
  transform: translateX(-50%) rotate(45deg);
}
.crop-hint {
  position: absolute;
  @apply top-18;
  left: 50%;
  z-index: 3;
  @apply m-0 py-1.5 px-2.5 rounded-4;
  background: var(--surface-elevation-2);
  box-shadow:
    inset 0 0 0 1px var(--outline-elevation-2),
    var(--elevation-sm);
  color: var(--ink-gray-8);
  @apply text-sm leading-5;
  pointer-events: none;
  transform: translateX(-50%);
}

:deep(.drawn-rectangle),
:deep(.drawn-diamond),
:deep(.drawn-ellipse),
:deep(.drawn-line),
:deep(.free-draw),
:deep(.drawn-image-border) {
  fill: none;
  stroke: var(--draw-ink);
  stroke-width: 1.5px;
  vector-effect: non-scaling-stroke;
}

:deep(.drawn-line),
:deep(.free-draw) {
  stroke-linecap: round;
  stroke-linejoin: round;
}

:deep(.will-erase) {
  opacity: 0.22;
  transition: opacity 180ms ease-out;
}
.infinite-canvas.is-erasing {
  cursor:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12'%3E%3Ccircle cx='6' cy='6' r='4.5' fill='white' fill-opacity='.8' stroke='%23171717' stroke-opacity='.55'/%3E%3C/svg%3E")
      6 6,
    crosshair;
}

:deep(.drawn-image-border) {
  fill: none;
}

.crop-mask {
  @apply fill-black-overlay-400;
  fill-rule: evenodd;
}
.crop-frame {
  fill: none;
  stroke: var(--selection-blue);
  stroke-width: 1px;
  stroke-dasharray: 4 3;
  vector-effect: non-scaling-stroke;
}

:deep(.drawn-text),
:deep(.shape-label) {
  fill: var(--draw-ink);
  font-family: InterVar, ui-sans-serif, system-ui, sans-serif;
  dominant-baseline: alphabetic;
  white-space: pre;
}

:deep(.shape-label) {
  text-anchor: middle;
  dominant-baseline: middle;
}

.text-editor {
  position: absolute;
  z-index: 2;
  outline: 0 !important;
  box-shadow: none !important;
  background: transparent;
  color: var(--draw-ink);
  font-family: InterVar, ui-sans-serif, system-ui, sans-serif;
  border-radius: 0;
  user-select: text;
  touch-action: auto;
}

.text-editor:focus {
  border: 0 !important;
  outline: 0 !important;
  box-shadow: none !important;
}

.text-editor.is-wrapped-editor {
  white-space: pre-wrap;
  outline: 1px dashed var(--outline-gray-3) !important;
  outline-offset: 4px;
}

.text-editor.is-label-editor {
  text-align: center;
  box-sizing: border-box;
  overflow: hidden;
  @apply p-0;
  resize: none;
  outline: 0 !important;
}

.text-box-preview {
  fill: color-mix(in srgb, var(--selection-blue) 6%, transparent);
  stroke: var(--selection-blue);
  stroke-dasharray: 4 3;
  stroke-width: 1px;
}

.drawn-diamond.is-pending,
.drawn-rectangle.is-pending,
.drawn-ellipse.is-pending,
.drawn-line.is-pending {
  stroke-dasharray: 4 3;
}

.selection-marquee {
  fill: color-mix(in srgb, var(--selection-blue) 13%, transparent);
  stroke: var(--selection-blue);
  stroke-width: 1px;
  vector-effect: non-scaling-stroke;
}

.selection-outline {
  fill: none;
  stroke: var(--selection-blue);
  stroke-width: 1px;
}

.selection-item-outline {
  fill: none;
  stroke: var(--selection-blue);
  stroke-width: 1px;
  stroke-dasharray: 4 3;
  vector-effect: non-scaling-stroke;
  pointer-events: none;
}

.lasso-outline {
  fill: none;
  stroke-dasharray: 4 4;
  stroke-width: 1.5px;
  vector-effect: non-scaling-stroke;
  pointer-events: none;
  animation: lasso-marching-ants 700ms linear infinite;
}

.lasso-outline--background {
  stroke: var(--draw-paper);
}
.lasso-outline--foreground {
  stroke: var(--selection-blue);
  stroke-dashoffset: 4;
}

@keyframes lasso-marching-ants {
  to {
    stroke-dashoffset: -8;
  }
}

.selection-outline,
.selection-handle,
.curve-handle,
.text-box-preview {
  vector-effect: non-scaling-stroke;
}

.attach-highlight > * {
  fill: none;
  stroke: var(--selection-blue);
  stroke-width: 4px;
  stroke-opacity: 0.45;
  vector-effect: non-scaling-stroke;
  pointer-events: none;
}

.selection-line {
  fill: none;
  stroke: var(--selection-blue);
  stroke-width: 6px;
  stroke-opacity: 0.2;
  vector-effect: non-scaling-stroke;
}

.selection-handle {
  fill: var(--draw-paper);
  stroke: var(--selection-blue);
  stroke-width: 1px;
  transition: fill 100ms ease;
}

.selection-handle.is-highlighted {
  fill: var(--selection-blue);
}

.selection-rotate-control {
  position: absolute;
  z-index: 1;
  display: flex;
  @apply size-5;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--selection-blue);
  border-radius: 50%;
  background: var(--surface-base);
  color: var(--selection-blue);
  pointer-events: none;
  transform: translate(-50%, -50%);
  transition:
    background-color 100ms ease,
    color 100ms ease;
}

.selection-rotate-control.is-highlighted {
  background: var(--selection-blue);
  color: var(--ink-base);
}

.selection-rotate-icon {
  width: 13px;
  height: 13px;
}

.curve-handle {
  fill: var(--draw-paper);
  stroke: var(--selection-blue);
  stroke-width: 1px;
}

@media (prefers-reduced-motion: reduce) {
  .selection-handle {
    transition: none;
  }
}

.guide-dot {
  fill: var(--draw-ink);
  fill-opacity: 0.15;
}

.viewport-panel {
  position: absolute;
  @apply left-4 bottom-4;
  z-index: 1;
  @apply rounded-5;
  background: var(--surface-elevation-2);
  box-shadow:
    inset 0 0 0 1px var(--outline-elevation-2),
    var(--elevation-sm);
}
.viewport-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  @apply gap-1 h-9 p-1;
}
.viewport-controls :deep(button) {
  @apply size-7 min-w-7 p-0 rounded-3;
}

.viewport-controls :deep(.zoom-reset) {
  @apply w-14;
}

.zoom-label {
  @apply min-w-10;
  color: var(--ink-gray-8);
  font-family: InterVar, ui-sans-serif, system-ui, sans-serif;
  @apply text-xs;
  font-weight: normal;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.viewport-control-icon {
  @apply size-4;
  stroke-width: 1.5;
}

@media (pointer: coarse) {
  .property-toolbar,
  .history-controls,
  .viewport-controls {
    @apply h-13;
  }

  .property-toolbar :deep(.property-color),
  .property-toolbar :deep(.property-tool),
  .property-toolbar :deep(.color-trigger--property),
  .history-controls :deep(button),
  .viewport-controls :deep(button) {
    @apply !size-11 min-w-11 min-h-11;
  }

  .property-text-control :deep(button) {
    @apply h-11 min-h-11;
  }

  .viewport-controls :deep(.zoom-reset) {
    @apply !w-14;
  }
}

@media (prefers-reduced-motion: reduce) {
  .infinite-canvas,
  .infinite-canvas * {
    transition: none !important;
  }
}
</style>
