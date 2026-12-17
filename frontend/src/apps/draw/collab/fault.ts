import * as Y from 'yjs'

import { parseScene } from '../canvas/selection'
import { isShapeField, readScene, ROOT } from './scene'

const ROOTS = new Set<string>(Object.values(ROOT))

function holdsListItems(type: Pick<Y.AbstractType<unknown>, '_start'>) {
  for (let item = type._start; item; item = item.right) {
    if (!item.deleted) return true
  }
  return false
}

function shapeFault(root: string, item: unknown) {
  if (!(item instanceof Y.Map)) return `schema: ${root} holds a bad value`
  for (const [key, value] of item.entries()) {
    if (!isShapeField(key)) return `schema: ${root} holds an unknown key`
    if (value instanceof Y.AbstractType) return `schema: ${root} holds a bad value`
  }
  return null
}

function sceneFault(doc: Y.Doc) {
  try {
    parseScene(readScene(doc))
    return null
  } catch {
    return 'schema: the scene does not draw'
  }
}

export function drawFault(doc: Y.Doc): string | null {
  for (const [name, type] of doc.share) {
    if (!ROOTS.has(name)) return 'schema: unknown root'
    if (holdsListItems(type)) return `schema: ${name} is not a map`
  }
  for (const root of doc.share.keys()) {
    for (const item of doc.getMap(root).values()) {
      const fault = shapeFault(root, item)
      if (fault) return fault
    }
  }
  return sceneFault(doc)
}
