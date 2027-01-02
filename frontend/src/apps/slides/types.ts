import type { CropRect, Point } from '@/apps/slides/utils/cropGeometry'

export type { Point }

export interface DrawRect {
  left: number
  top: number
  width: number
  height: number
}

export interface ConnectorEnd {
  elementId: string
  anchor: string
}

export interface ConnectorConfig {
  route: string
  start: ConnectorEnd | null
  end: ConnectorEnd | null
}

export interface RoutedConnectorBox {
  left: number
  top: number
  width: number
  height: number
  rotation: number
  points?: Point[]
}

export type ShapeBounds =
  | {
      left: number
      top: number
      width: number
      height: number
      rotation?: number
      points?: Point[]
    }
  | { x1: number; y1: number; x2: number; y2: number }

export interface EditorStyles {
  textAlign: string | null
  lineHeight: number | string | null
  bold: boolean
  italic: boolean
  strike: boolean
  underline: boolean
  textTransform: string
  fontSize: number | null
  fontFamily: string | null
  color: string | null
  letterSpacing: number | null
  opacity: number | string | null
  bulletList: boolean
  orderedList: boolean
  cellFill: string | null
}

export interface CommandHistory {
  execute: (command: unknown) => void
  undo: () => void
  redo: () => void
  canUndo?: boolean
  canRedo?: boolean
}

export interface SlideElementData {
  id: string
  type?: string
  left?: number
  top?: number
  width?: number | null
  height?: number | null
  rotation?: number
  zIndex?: number
  locked?: boolean
  opacity?: number
  shapeType?: string
  fillColor?: string
  strokeColor?: string
  strokeWidth?: number
  strokeStyle?: string
  borderRadius?: number
  borderStyle?: string
  borderColor?: string
  borderWidth?: number
  shadowColor?: string
  shadowBlur?: number
  shadowOpacity?: number
  shadowOffset?: number
  shadowAngle?: number
  invertX?: number
  invertY?: number
  src?: string
  poster?: string
  attachmentName?: string
  useTemplateDimensions?: boolean
  crop?: CropRect | null
  autoplay?: boolean
  loop?: boolean
  playbackRate?: number
  content?: string
  color?: string
  gridWidth?: number
  gridColor?: string
  bandedRows?: boolean
  bandColor?: string
  transform?: string
  transformOrigin?: string
  points?: Point[]
  markerStart?: string
  markerEnd?: string
  lineHeight?: string | number
  connector?: ConnectorConfig | null
  refId?: string
  originId?: string
  editorMetadata?: Record<string, unknown>
}

export interface SlideData {
  name?: string
  parent?: string
  clientId?: string
  idx?: number
  background?: string
  transition?: string
  transitionDuration?: number | string
  fadeUnmatchedElements?: boolean | number
  advanceAfter?: number | string | null
  thumbnail?: string | null
  compositePlaceholder?: string
  elements: SlideElementData[]
}
