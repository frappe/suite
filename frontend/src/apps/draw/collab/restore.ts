import * as Y from 'yjs'

import { readScene, writeScene } from './scene'

export function restoreEdit(current: Y.Doc, state: Uint8Array) {
  const version = new Y.Doc()
  try {
    Y.applyUpdate(version, state)
    writeScene(current, readScene(version))
  } finally {
    version.destroy()
  }
}
