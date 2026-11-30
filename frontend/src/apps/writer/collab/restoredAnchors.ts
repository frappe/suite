import * as yjs from 'yjs'

import type { VersionBody } from '@/apps/writer/surface/versions'

import { encodeAnchor, heldId, readAnchor } from './anchors'
import { BODY_FIELD } from './field'
import { loadVersion, type Parent } from './old-media'

export interface AnchoredThread {
  name: string
  anchor: string
}

export function restoredAnchors(
  current: yjs.Doc,
  lineage: string,
  target: VersionBody,
  threads: AnchoredThread[],
) {
  if (!('state' in target) || target.lineage !== lineage) {
    return {}
  }

  const version = new yjs.Doc()
  try {
    loadVersion(version, target.state)
    return anchorsIn(current, version, threads)
  } finally {
    version.destroy()
  }
}

function anchorsIn(current: yjs.Doc, version: yjs.Doc, threads: AnchoredThread[]) {
  const anchors: Record<string, string> = {}
  for (const thread of threads) {
    const anchor = restoredAnchor(current, version, thread.anchor)
    if (anchor) {
      anchors[thread.name] = anchor
    }
  }

  return anchors
}

function restoredAnchor(current: yjs.Doc, version: yjs.Doc, anchor: string) {
  const read = readAnchor(anchor)
  if (read.kind !== 'text') {
    return null
  }

  const ends = [read.start, read.end]
  const isOnItsText = ends.every((end) => isLive(current, end))
  if (isOnItsText || !ends.every((end) => isLive(version, end))) {
    return null
  }

  const start = sameSpot(current, version, read.start)
  const end = sameSpot(current, version, read.end)
  if (!start || !end) {
    return null
  }

  return encodeAnchor(start, end, read.quote)
}

function isLive(doc: yjs.Doc, position: yjs.RelativePosition) {
  const absolute = yjs.createAbsolutePositionFromRelativePosition(position, doc)
  if (!absolute) {
    return false
  }

  const again = yjs.createRelativePositionFromTypeIndex(
    absolute.type,
    absolute.index,
    position.assoc,
  )
  return isSameId(heldId(position), heldId(again))
}

function isSameId(left: yjs.ID | null, right: yjs.ID | null) {
  return left !== null && right !== null && yjs.compareIDs(left, right)
}

function sameSpot(current: yjs.Doc, version: yjs.Doc, position: yjs.RelativePosition) {
  const absolute = yjs.createAbsolutePositionFromRelativePosition(position, version)!
  const path = pathOf(version.getXmlFragment(BODY_FIELD), absolute.type)
  const type = path && typeAt(current.getXmlFragment(BODY_FIELD), path)
  if (!(type instanceof yjs.XmlText) || absolute.index > type.length) {
    return null
  }

  return yjs.createRelativePositionFromTypeIndex(type, absolute.index, position.assoc)
}

function pathOf(body: yjs.XmlFragment, type: yjs.AbstractType<unknown>) {
  const path: number[] = []
  let child: yjs.AbstractType<unknown> | Parent = type
  while (child !== body) {
    const parent: typeof type.parent = child.parent
    if (!(parent instanceof yjs.XmlElement) && !(parent instanceof yjs.XmlFragment)) {
      return null
    }

    path.unshift(parent.toArray().findIndex((candidate) => candidate === child))
    child = parent
  }

  return path
}

function typeAt(body: yjs.XmlFragment, path: number[]) {
  let node: Parent | yjs.XmlText | undefined = body
  for (const index of path) {
    if (!(node instanceof yjs.XmlFragment || node instanceof yjs.XmlElement)) {
      return null
    }

    const child = node.get(index)
    if (!(child instanceof yjs.XmlFragment) && !(child instanceof yjs.XmlText)) return null
    node = child
  }

  return node ?? null
}
