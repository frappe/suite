import { ref, shallowRef } from 'vue'

import { translate as __ } from '@/platform/translation'

import type {
  CanvasHost,
  CanvasView,
  DrawingDocument,
  PeerOnCanvas,
} from '../canvas/drawingDocument'
import type { Scene } from '../canvas/selection'

export interface VersionDrawing extends DrawingDocument {
  show: (scene: Scene) => void
  wait: () => void
}

export function createVersionDrawing(
  pictureUrl: (source: string) => string,
  view: CanvasView | null,
): VersionDrawing {
  const loading = ref(true)
  const followedView = shallowRef<CanvasView | null>(view)
  let host: CanvasHost | null = null
  let shown: Scene = { rectangles: [], lines: [] }

  return {
    loading,
    editable: ref(false),
    mayEdit: ref(false),
    canUndo: ref(false),
    canRedo: ref(false),
    peers: shallowRef<readonly PeerOnCanvas[]>([]),
    followedView,
    attach(next) {
      host = next
      next.show(shown)
      return () => {
        if (host === next) host = null
      }
    },
    commit() {},
    settle() {},
    undo: () => false,
    redo: () => false,
    flush: async () => {},
    storePicture: () => Promise.reject(new Error(__("A saved version can't be changed"))),
    adoptPictures: async () => new Map(),
    pictureUrl,
    pointAt() {},
    select() {},
    preview() {},
    laser() {},
    showView() {},
    unfollow() {
      followedView.value = null
    },
    ownsKeyboard: () => false,
    show(scene) {
      shown = scene
      loading.value = false
      host?.show(scene)
    },
    wait() {
      loading.value = true
    },
  }
}
