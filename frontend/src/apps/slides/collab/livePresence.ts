import type { Awareness } from 'y-protocols/awareness'

import type { RoomPresence } from '@/platform/collab'

export const MAX_SHARED_ELEMENTS = 20

const CURSOR = 'cursor'

interface PeerState {
  [CURSOR]?: unknown
  [field: string]: unknown
}

interface Caret {
  anchor: unknown
  head: unknown
}

export interface PeerPosition {
  anchor?: unknown
  head?: unknown
  elements?: string[]
  count?: number
  slide?: string
}

function caretOf(cursor: unknown): Caret | null {
  if (!cursor || typeof cursor !== 'object' || !('anchor' in cursor) || !('head' in cursor)) {
    return null
  }

  return { anchor: cursor.anchor, head: cursor.head }
}

function caretOnly(state: PeerState): PeerState {
  return { ...state, [CURSOR]: caretOf(state[CURSOR]) }
}

export function sharedPresence(presence: RoomPresence, canWrite: () => boolean) {
  const { awareness } = presence
  let caret: Caret | null = null
  let selected: string[] = []
  let slide: string | null = null

  function publish() {
    const ownCaret = canWrite() ? caret : null
    if (!ownCaret && !selected.length && !slide) {
      awareness.setLocalStateField(CURSOR, null)
      return
    }

    const position: PeerPosition = { ...ownCaret }
    if (selected.length) {
      position.elements = selected.slice(0, MAX_SHARED_ELEMENTS)
      position.count = selected.length
    }
    if (slide) position.slide = slide
    awareness.setLocalStateField(CURSOR, position)
  }

  const caretAwareness: Awareness = Object.assign(Object.create(awareness), {
    getStates() {
      const states = new Map<number, PeerState>()
      awareness.getStates().forEach((state, id) => states.set(id, caretOnly(state)))
      return states
    },
    getLocalState() {
      const state = awareness.getLocalState()
      return state && caretOnly(state)
    },
    setLocalStateField(field: string, value: unknown) {
      if (field !== CURSOR) {
        awareness.setLocalStateField(field, value)
        return
      }

      caret = caretOf(value)
      publish()
    },
  })

  const textPresence: RoomPresence = {
    awareness: caretAwareness,
    get peers() {
      return presence.peers
    },
    get ownPid() {
      return presence.ownPid
    },
    get ownArrival() {
      return presence.ownArrival
    },
    onChange: (listener) => presence.onChange(listener),
  }

  return {
    textPresence,
    publishSelection(ids: string[]) {
      selected = ids
      publish()
    },
    publishSlide(id: string | null) {
      slide = id
      publish()
    },
  }
}

export function slideOf(cursor: unknown): string | null {
  return cursor &&
    typeof cursor === 'object' &&
    'slide' in cursor &&
    typeof cursor.slide === 'string'
    ? cursor.slide
    : null
}

export function selectionOf(cursor: unknown) {
  if (!cursor || typeof cursor !== 'object' || !('elements' in cursor) || !('count' in cursor)) {
    return null
  }

  const { elements, count } = cursor
  if (!Array.isArray(elements) || typeof count !== 'number') {
    return null
  }

  return { elements: elements.filter((id): id is string => typeof id === 'string'), count }
}
