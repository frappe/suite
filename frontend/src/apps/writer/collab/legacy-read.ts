import { getSchema } from '@tiptap/core'
import { applyUpdate, Doc, XmlElement, XmlFragment, XmlText, type AbstractType } from 'yjs'

import { BODY_FIELD } from '@/apps/writer/collab/field'
import { writerSchema } from '@/apps/writer/schema'

const schema = getSchema(writerSchema())

export interface LegacyBody {
  content: string | null
  html: string | null
  collab: number
  ycomments: string | null
}

export function isContent(type: AbstractType<unknown>) {
  if (type instanceof XmlText) {
    return type.length > 0
  }

  return (
    type instanceof XmlElement &&
    (isAtomName(type.nodeName) ||
      Object.values(type.getAttributes()).some((value) => value != null))
  )
}

const OLD_TOC = 'tocNode'

export function isHintOnlyToc(part: AbstractType<unknown>) {
  return (
    part instanceof XmlElement &&
    part.nodeName === OLD_TOC &&
    Object.entries(part.getAttributes()).every(
      ([key, value]) => key === 'placeholder' || value == null,
    ) &&
    !!part.createTreeWalker(isContent).next().done
  )
}

const WORDLESS = new Set(['paragraph', 'heading', 'hardBreak'])

function isWordOrPart(type: AbstractType<unknown>) {
  if (type instanceof XmlText) {
    return type.length > 0
  }

  if (isHintOnlyToc(type)) {
    return false
  }

  return (
    type instanceof XmlElement &&
    (isAtomName(type.nodeName) ||
      MEDIA.has(type.nodeName) ||
      (!type.length && !WORDLESS.has(type.nodeName)))
  )
}

function holdsNothing(body: XmlFragment) {
  return !!body.createTreeWalker(isWordOrPart).next().done
}

export function isAtomName(name: string) {
  const type = schema.nodes[name]
  return !!type && type.isLeaf && !type.isText && name !== 'hardBreak'
}

function decoded(content: string) {
  const old = new Doc()
  try {
    applyUpdate(
      old,
      Uint8Array.from(atob(content), (char) => char.charCodeAt(0)),
    )
  } catch {
    return null
  }

  return old
}

export const MEDIA = new Set(['resizableMedia', 'image', 'video'])

export type LegacyRead =
  | { case: 'yjs'; old: Doc }
  | { case: 'empty-yjs'; old: Doc; html: string }
  | { case: 'no-yjs'; html: string }
  | { case: 'unreadable-yjs'; html: string }

export function readLegacy(legacy: LegacyBody): LegacyRead {
  const html = legacy.html ?? ''
  if (legacy.collab === 0 || !legacy.content) {
    return { case: 'no-yjs', html }
  }

  const old = decoded(legacy.content)
  if (!old) {
    return { case: 'unreadable-yjs', html }
  }

  if (holdsNothing(old.getXmlFragment(BODY_FIELD))) {
    return { case: 'empty-yjs', old, html }
  }

  return { case: 'yjs', old }
}
