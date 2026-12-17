import type { CollabAdapter } from '@/platform/collab'
import { caretPosition } from '@/platform/collab/carets'

import declared from '../../../../../suite/slides/content/schema.json'
import { MAX_SHARED_ELEMENTS, selectionOf, slideOf, type PeerPosition } from './livePresence'

function toPeerPosition(raw: unknown) {
  const caret = caretPosition(raw)
  const selection = selectionOf(raw)
  const slide = slideOf(raw)
  if (!selection && !slide) {
    return caret
  }

  const position: PeerPosition = { ...caret }
  if (selection) {
    const elements = selection.elements.slice(0, MAX_SHARED_ELEMENTS)
    position.elements = elements
    position.count = Math.max(selection.count, elements.length)
  }
  if (slide) position.slide = slide
  return position
}

export const slidesAdapter: CollabAdapter = {
  app: 'slides',
  schemaVersion: declared.schema,
  toPeerPosition,
  readersSharePosition: true,
}
