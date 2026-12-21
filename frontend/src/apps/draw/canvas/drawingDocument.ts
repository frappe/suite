import { inject, type InjectionKey, type Ref } from 'vue'

import type { PeerColour } from '@/platform/collab/colours'
import { translate as __ } from '@/platform/translation'

import type { PeerDraft, PeerLaser } from '../collab/presence'
import type { Point } from './geometry'
import type { Scene } from './selection'

export interface CanvasHost {
  scene: () => Scene
  show: (scene: Scene) => void
  isBusy: () => boolean
}

export interface CanvasView {
  x: number
  y: number
  scale: number
}

export interface PeerOnCanvas {
  pid: number
  user: string
  name: string
  colour: PeerColour | undefined
  pointer: Point | null
  selection: string[]
  draft: PeerDraft | null
  laser: PeerLaser | null
  view: CanvasView | null
}

export interface DrawingDocument {
  readonly loading: Readonly<Ref<boolean>>
  readonly editable: Readonly<Ref<boolean>>
  readonly mayEdit: Readonly<Ref<boolean>>
  readonly canUndo: Readonly<Ref<boolean>>
  readonly canRedo: Readonly<Ref<boolean>>
  readonly peers: Readonly<Ref<readonly PeerOnCanvas[]>>
  readonly followedView: Readonly<Ref<CanvasView | null>>
  attach: (host: CanvasHost) => () => void
  commit: (continueStep?: boolean) => void
  settle: () => void
  undo: () => boolean
  redo: () => boolean
  flush: () => Promise<void>
  storePicture: (file: File) => Promise<string>
  adoptPictures?: (sources: readonly string[]) => Promise<Map<string, string>>
  pictureUrl: (source: string) => string
  pointAt: (point: Point | null) => void
  select: (ids: readonly string[]) => void
  preview: (draft: PeerDraft | null, finished?: boolean) => void
  laser: (point: Point | null, newStroke?: boolean) => void
  showView: (view: CanvasView) => void
  unfollow: () => void
  ownsKeyboard: () => boolean
}

export const DRAWING_DOCUMENT: InjectionKey<DrawingDocument> = Symbol('draw-document')

export function useDrawingDocument(): DrawingDocument {
  const drawing = inject(DRAWING_DOCUMENT)
  if (!drawing) throw new Error(__('Drawing editor requires a document session.'))
  return drawing
}
