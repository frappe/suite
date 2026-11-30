import * as Y from 'yjs'

import { drawnSlides } from '@/apps/slides/collab/drawnDeck'
import { rowSlides } from '@/apps/slides/stores/presentation'

import type { VersionBody } from './versions'

export function versionSlides(body: VersionBody): Record<string, unknown>[] {
  if ('legacySlides' in body) {
    return rowSlides(body.legacySlides)
  }

  const doc = new Y.Doc()
  Y.applyUpdate(doc, body.state)
  return drawnSlides(doc)
}
