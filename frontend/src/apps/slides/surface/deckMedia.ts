import { shallowReactive } from 'vue'

import { openMediaReader, type CredentialGrouper, type MediaReader } from '@/apps/drive'
import { isMediaNodeId, type DocumentMedia } from '@/apps/slides/stores/documentMedia'
import type { ImperativeClient } from '@/platform/server-state/types'

import type { CompositeItem } from './compositeGroups'

export interface DeckMedia {
  readonly media: DocumentMedia
  addReferences(items: readonly CompositeItem[]): void
  dispose(): void
}

export function createDeckMedia(
  own: DocumentMedia,
  credentials: Pick<CredentialGrouper, 'group' | 'context'>,
  client: ImperativeClient,
): DeckMedia {
  const readers = new Map<string, MediaReader>()
  const holders = shallowReactive(new Map<string, MediaReader>())

  function readerOf(node: string): MediaReader {
    let reader = readers.get(node)
    if (!reader) {
      const context = credentials.group([node])[0]?.context ?? credentials.context
      reader = openMediaReader(node, { client, context })
      readers.set(node, reader)
    }
    return reader
  }

  return {
    media: (id) => holders.get(id)?.media(id) ?? own(id),
    addReferences(items) {
      for (const { answer } of items) {
        if (!answer?.readable || !answer.node || !answer.slides) continue

        const reader = readerOf(answer.node)
        for (const id of answer.slides.flatMap(slideMediaIds)) {
          if (holders.get(id) !== reader) holders.set(id, reader)
        }
      }
    },
    dispose() {
      for (const reader of readers.values()) reader.dispose()
      readers.clear()
      holders.clear()
    },
  }
}

function slideMediaIds(slide: unknown): string[] {
  if (!isRecord(slide)) return []

  const elements = listOf(slide.elements).filter(isRecord)
  return [...elements.flatMap((element) => [element.src, element.poster]), slide.background].filter(
    isMediaNodeId,
  )
}

function listOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  if (typeof value !== 'string') return []

  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
