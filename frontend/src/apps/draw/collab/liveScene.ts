import * as Y from 'yjs'

import {
  recordOf,
  ROOT,
  sceneReader,
  writeChanges,
  type PlainScene,
  type SceneRecord,
  type StoredScene,
} from './scene'

const LOCAL_ORIGIN = 'draw-live-scene'

export interface LiveSceneHost {
  scene: () => PlainScene
  show: (scene: StoredScene) => void
  isBusy: () => boolean
  canWrite: () => boolean
  onSteps?: () => void
}

export interface LiveScene {
  readonly doc: Y.Doc
  push: (continueStep?: boolean) => string[]
  apply: (scene: PlainScene) => boolean
  settle: () => void
  undo: () => boolean
  redo: () => boolean
  canUndo: () => boolean
  canRedo: () => boolean
  forgetSteps: () => void
  stop: () => void
}

export function openLiveScene(doc: Y.Doc, host: LiveSceneHost): LiveScene {
  const roots = [doc.getMap(ROOT.rectangles), doc.getMap(ROOT.lines)]
  const steps = new Y.UndoManager(roots, {
    trackedOrigins: new Set([LOCAL_ORIGIN]),
    captureTimeout: 0,
  })
  const reader = sceneReader(doc)
  let shown: SceneRecord = reader.recordOf(reader.read())
  let isStale = false

  function show() {
    const scene = reader.read()
    shown = reader.recordOf(scene)
    isStale = false
    host.show(scene)
  }

  function onTransaction(transaction: Y.Transaction) {
    reader.forget(transaction)
    if (transaction.origin === LOCAL_ORIGIN || transaction.changed.size === 0) return
    if (host.isBusy() && transaction.origin !== steps) isStale = true
    else show()
  }

  function settle() {
    if (isStale && !host.isBusy()) show()
  }

  function push(continueStep = false) {
    if (!host.canWrite()) return []
    const next = recordOf(host.scene())
    let touched: string[] = []
    if (continueStep) steps.captureTimeout = Number.POSITIVE_INFINITY
    try {
      doc.transact(() => {
        touched = writeChanges(doc, shown, next)
      }, LOCAL_ORIGIN)
    } finally {
      steps.captureTimeout = 0
    }
    shown = next
    if (isStale) settle()
    return touched
  }

  function apply(scene: PlainScene) {
    if (!host.canWrite()) return false
    push()
    const next = recordOf(scene)
    doc.transact(() => writeChanges(doc, shown, next), LOCAL_ORIGIN)
    show()
    return true
  }

  function step(run: () => unknown) {
    if (!host.canWrite()) return false
    push()
    return run() !== null
  }

  const announce = () => host.onSteps?.()
  doc.on('afterTransaction', onTransaction)
  steps.on('stack-item-added', announce)
  steps.on('stack-item-popped', announce)
  steps.on('stack-cleared', announce)

  return {
    doc,
    push,
    apply,
    settle,
    undo: () => step(() => steps.undo()),
    redo: () => step(() => steps.redo()),
    canUndo: () => steps.canUndo(),
    canRedo: () => steps.canRedo(),
    forgetSteps: () => steps.clear(),
    stop() {
      doc.off('afterTransaction', onTransaction)
      steps.off('stack-item-added', announce)
      steps.off('stack-item-popped', announce)
      steps.off('stack-cleared', announce)
      steps.destroy()
    },
  }
}
