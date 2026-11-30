import type { Node as PMNode } from '@tiptap/pm/model'
import type { EditorState } from '@tiptap/pm/state'
import {
  absolutePositionToRelativePosition,
  relativePositionToAbsolutePosition,
  ySyncPluginKey,
} from '@tiptap/y-tiptap'
import * as yjs from 'yjs'

import type { ThreadPlace } from '@/apps/drive'

import { encodeAnchor, heldId, readAnchor } from './anchors'

export type { ThreadPlace }

export function placeThread(state: EditorState, anchor: string): ThreadPlace {
  const read = readAnchor(anchor)
  if (read.kind !== 'text') {
    return read
  }

  const sync = ySyncPluginKey.getState(state)
  const hasArrived = sync?.binding && isInDoc(sync.doc, read.start) && isInDoc(sync.doc, read.end)
  if (!hasArrived) {
    return { kind: 'arriving', quote: read.quote }
  }

  const { doc, type, binding } = sync
  const { mapping, hidden } = binding
  const [from, to] = [read.start, read.end].map((end) => {
    if (isInDeletedBlock(doc, end)) {
      return null
    }

    return relativePositionToAbsolutePosition(doc, type, end, mapping, hidden)
  })
  if (from === null || to === null) {
    return { kind: 'deleted', quote: read.quote }
  }

  const size = state.doc.content.size
  if (from > size || to > size) {
    return { kind: 'arriving', quote: read.quote }
  }

  if (from >= to || !holdsLeaf(state.doc, from, to)) {
    return { kind: 'deleted', quote: read.quote }
  }

  return { kind: 'text', from, to, quote: read.quote }
}

export function anchorSelection(state: EditorState): string | null {
  const { from, to } = state.selection
  const sync = ySyncPluginKey.getState(state)
  if (from === to || !sync?.binding) {
    return null
  }

  const { doc, type, binding } = sync
  const { mapping, hidden } = binding
  const start = positionAt(doc, absolutePositionToRelativePosition(from, type, mapping, hidden), 0)
  const end = positionAt(doc, absolutePositionToRelativePosition(to, type, mapping, hidden), -1)
  return encodeAnchor(start, end, quoteBetween(state.doc, from, to))
}

export function quoteBetween(doc: PMNode, from: number, to: number) {
  return doc.textBetween(from, to, ' ', atomText)
}

function atomText(node: PMNode): string {
  return node.type.spec.toText?.({ node }) ?? ''
}

function positionAt(doc: yjs.Doc, position: yjs.RelativePosition, assoc: number) {
  const absolute = yjs.createAbsolutePositionFromRelativePosition(position, doc)!
  return yjs.createRelativePositionFromTypeIndex(absolute.type, absolute.index, assoc)
}

function isInDeletedBlock(doc: yjs.Doc, position: yjs.RelativePosition) {
  return yjs.createAbsolutePositionFromRelativePosition(position, doc)?.type._item?.deleted ?? false
}

function holdsLeaf(doc: PMNode, from: number, to: number) {
  let hasLeaf = false
  doc.nodesBetween(from, to, (node) => {
    hasLeaf ||= node.isLeaf
    return !hasLeaf
  })
  return hasLeaf
}

function isInDoc(doc: yjs.Doc, position: yjs.RelativePosition) {
  const id = heldId(position)
  return !id || yjs.getState(doc.store, id.client) > id.clock
}
