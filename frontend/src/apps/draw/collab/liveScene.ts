import * as Y from 'yjs'

import {
  createSceneCache,
  forgetChanged,
  readScene,
  recordOf,
  ROOT,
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
  push: () => string[]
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
  const cache = createSceneCache()
  let shown: SceneRecord = recordOf(readScene(doc, cache), cache)
  let isStale = false

  function show() {
    const scene = readScene(doc, cache)
    shown = recordOf(scene, cache)
    isStale = false
    host.show(scene)
  }

  function onTransaction(transaction: Y.Transaction) {
    forgetChanged(cache, transaction)
    if (transaction.origin === LOCAL_ORIGIN || transaction.changed.size === 0) return
    if (host.isBusy() && transaction.origin !== steps) isStale = true
    else show()
  }

  function settle() {
    if (isStale && !host.isBusy()) show()
  }

  function push() {
    if (!host.canWrite()) return []
    const next = recordOf(host.scene())
    let touched: string[] = []
    doc.transact(() => {
      touched = writeChanges(doc, shown, next)
    }, LOCAL_ORIGIN)
    shown = next
    if (isStale) settle()
    return touched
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
