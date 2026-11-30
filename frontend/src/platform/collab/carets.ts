import { Extension, type Editor } from '@tiptap/core'
import { Plugin } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import {
  relativePositionToAbsolutePosition,
  setMeta,
  yCursorPlugin,
  yCursorPluginKey,
  ySyncPluginKey,
} from '@tiptap/y-tiptap'
import type { Awareness } from 'y-protocols/awareness'
import * as yjs from 'yjs'

import type { RoomPresence } from '@/platform/collab'
import { colourStyle, type PeerColour } from '@/platform/collab/colours'

import { GUEST_USER, peerName, personIdleSince, presenceColours, whenNamed } from './peers'

interface CaretUser {
  id: string
}

type ColourOf = (peerId: number) => PeerColour | undefined

function paint(element: HTMLElement, colour: PeerColour | undefined) {
  if (!colour) return

  for (const [property, value] of Object.entries(colourStyle(colour))) {
    element.style.setProperty(property, value)
  }
}

function repaint(view: EditorView, colourOf: ColourOf) {
  if (view.isDestroyed) return

  const carets = view.dom.querySelectorAll<HTMLElement>('.collaboration-carets__caret')
  for (const caret of carets) {
    paint(caret, colourOf(Number(caret.dataset.peer)))
  }

  setMeta(view, yCursorPluginKey, { awarenessUpdated: true })
}

function canPlace(editor: Editor, position: unknown) {
  const syncState = ySyncPluginKey.getState(editor.state)
  if (!syncState?.binding) {
    return false
  }

  const relative = yjs.createRelativePositionFromJSON(position)
  const absolute = relativePositionToAbsolutePosition(
    syncState.doc,
    syncState.type,
    relative,
    syncState.binding.mapping,
    syncState.binding.hidden,
  )
  return absolute !== null
}

function flagName(user: string, peerId: number) {
  const name = peerName(user, peerId)
  if (user === GUEST_USER) {
    return name
  }

  const [firstName] = name.split(' ')
  return firstName
}

function caretDrawer(flags: NameFlags, colourOf: ColourOf) {
  return (user: CaretUser, peerId: number) => {
    const caret = document.createElement('span')
    caret.classList.add('collaboration-carets__caret', 'peer-colour')
    caret.classList.toggle(QUIET, !flags.isNamed(peerId))
    caret.classList.toggle(IDLE, flags.isIdle(peerId))
    caret.dataset.peer = String(peerId)
    paint(caret, colourOf(peerId))

    const label = document.createElement('div')
    label.classList.add('collaboration-carets__label')
    label.textContent = flagName(user.id, peerId)

    void whenNamed(user.id, () => {
      label.textContent = flagName(user.id, peerId)
    })

    caret.append(label)
    return caret
  }
}

function styleText(colour: PeerColour | undefined) {
  if (!colour) {
    return ''
  }

  const properties = Object.entries(colourStyle(colour))
  return properties.map(([property, value]) => `${property}: ${value}`).join('; ')
}

function selectionShader(colourOf: ColourOf) {
  return (_: CaretUser, peerId: number) => ({
    class: 'collaboration-carets__selection peer-colour',
    style: styleText(colourOf(peerId)),
  })
}

function flagsPlugin(presence: RoomPresence, flags: NameFlags, colourOf: ColourOf) {
  return new Plugin({
    view(view) {
      const stopListening = presence.onChange(() => repaint(view, colourOf))
      flags.showIn(view)
      return {
        update: () => flags.settle(),
        destroy() {
          stopListening()
          flags.destroy()
        },
      }
    },
  })
}

function caretPlugins(editor: Editor, presence: RoomPresence) {
  const awareness = presence.awareness
  function colourOf(peerId: number) {
    return presenceColours(presence).get(peerId)
  }

  function isIdle(peerId: number) {
    return personIdleSince(presence.peers, peerId) !== null
  }

  const flags = new NameFlags(awareness, isIdle)

  const cursorOptions = {
    awarenessStateFilter: (_: number, id: number) => id !== 0,
    cursorBuilder: caretDrawer(flags, colourOf),
    selectionBuilder: selectionShader(colourOf),
  }

  const placedAwareness = withHeldCarets(awareness, (position) => canPlace(editor, position))
  // SAFETY: the pinned cursor plugin uses only getStates/getLocalState, setLocalStateField, on and off; HeldAwareness forwards those exact members.
  return [
    yCursorPlugin(placedAwareness as Awareness, cursorOptions),
    flagsPlugin(presence, flags, colourOf),
  ]
}

export const Carets = Extension.create<{ presence: RoomPresence | null }>({
  name: 'collabCarets',
  addOptions: () => ({ presence: null }),
  onTransaction({ transaction }) {
    const presence = this.options.presence
    const sync = transaction.getMeta(ySyncPluginKey)
    const isOwnEdit = !sync?.isChangeOrigin || sync.isUndoRedoOperation
    if (!presence || !transaction.docChanged || !isOwnEdit || !this.editor.view.hasFocus()) return

    const typed = Number(presence.awareness.getLocalState()?.typed ?? 0)
    presence.awareness.setLocalStateField('typed', typed + 1)
  },
  addProseMirrorPlugins() {
    if (!this.options.presence) {
      return []
    }

    return caretPlugins(this.editor, this.options.presence)
  },
})

const NAME_SHOWN_MS = 3000
const QUIET = 'collaboration-carets__caret--quiet'
const IDLE = 'collaboration-carets__caret--idle'
const FLIPPED = 'collaboration-carets__caret--flipped'

type Box = ReturnType<EditorView['coordsAtPos']>

function ownCaretBox(view: EditorView) {
  if (!view.hasFocus()) {
    return null
  }

  return view.coordsAtPos(view.state.selection.head)
}

const FLAG_HEIGHT = 16
const FLAG_PADDING = 12
const FLAG_TUCK = 1
const FLAG_FONT = '500 11px ui-sans-serif, -apple-system, sans-serif'
const CARET_MIDDLE = 0.5

let nameRuler: CanvasRenderingContext2D | null = null

function nameWidth(name: string) {
  nameRuler ??= document.createElement('canvas').getContext('2d')
  if (!nameRuler) {
    return 0
  }

  nameRuler.font = FLAG_FONT
  return nameRuler.measureText(name).width
}

function isOverOwnCaret(caret: HTMLElement, own: Box | null) {
  if (!own) {
    return false
  }

  const { left, top } = caret.getBoundingClientRect()
  const right = left + nameWidth(caret.textContent ?? '') + FLAG_PADDING
  const bottom = top + FLAG_TUCK
  const middle = own.top + (own.bottom - own.top) * CARET_MIDDLE
  const isWithin = own.left >= left && own.left <= right
  return isWithin && middle > bottom - FLAG_HEIGHT && middle < bottom
}

function isPastRightEdge(caret: HTMLElement, editor: HTMLElement) {
  const right =
    caret.getBoundingClientRect().left + nameWidth(caret.textContent ?? '') + FLAG_PADDING
  return right > editor.getBoundingClientRect().right
}

class NameFlags {
  private actions = new Map<number, string>()
  private timers = new Map<number, ReturnType<typeof setTimeout>>()
  private shownIn: EditorView | null = null

  constructor(
    private readonly awareness: Awareness,
    readonly isIdle: (peerId: number) => boolean,
  ) {}

  isNamed(peerId: number) {
    return this.timers.has(peerId)
  }

  showIn(view: EditorView) {
    this.shownIn = view
    this.awareness.on('change', this.onAwarenessChange)
  }

  settle() {
    const view = this.shownIn
    if (!view || view.isDestroyed) return

    const ownCaret = ownCaretBox(view)
    const carets = view.dom.querySelectorAll<HTMLElement>('.collaboration-carets__caret')
    for (const caret of carets) {
      const peerId = Number(caret.dataset.peer)
      const isNamed = this.isNamed(peerId) && !isOverOwnCaret(caret, ownCaret)
      caret.classList.toggle(QUIET, !isNamed)
      caret.classList.toggle(IDLE, this.isIdle(peerId))
      caret.classList.toggle(FLIPPED, isPastRightEdge(caret, view.dom))
    }
  }

  destroy() {
    this.shownIn = null
    this.awareness.off('change', this.onAwarenessChange)
    for (const peerId of [...this.timers.keys()]) {
      this.forget(peerId)
    }
  }

  private forget(peerId: number) {
    clearTimeout(this.timers.get(peerId))
    this.timers.delete(peerId)
    this.actions.delete(peerId)
  }

  private quieten(peerId: number) {
    this.timers.delete(peerId)
    this.settle()
  }

  private onAwarenessChange = ({ added, updated, removed }: Record<string, number[]>) => {
    for (const peerId of removed) {
      this.forget(peerId)
    }

    const peerIds = [...added, ...updated].filter((peerId) => peerId !== this.awareness.clientID)
    for (const peerId of peerIds) {
      const { cursor = null, typed = null } = this.awareness.getStates().get(peerId) ?? {}
      const action = JSON.stringify([cursor, typed])
      if (this.actions.get(peerId) === action) continue

      this.actions.set(peerId, action)
      clearTimeout(this.timers.get(peerId))
      this.timers.set(
        peerId,
        setTimeout(() => this.quieten(peerId), NAME_SHOWN_MS),
      )
    }

    this.settle()
  }
}

interface Caret {
  anchor: unknown
  head: unknown
}

function isCaret(value: unknown): value is Caret {
  return !!value && typeof value === 'object' && 'anchor' in value && 'head' in value
}

type HeldAwareness = Pick<
  Awareness,
  'getStates' | 'getLocalState' | 'setLocalStateField' | 'on' | 'off'
>

type AwarenessStates = ReturnType<Awareness['getStates']>

function heldStates(
  states: AwarenessStates,
  heldCarets: Map<number, Caret>,
  canPlacePosition: (position: unknown) => boolean,
) {
  for (const id of heldCarets.keys()) {
    if (!states.get(id)?.cursor) {
      heldCarets.delete(id)
    }
  }

  const shownStates = new Map<number, Record<string, unknown>>()
  for (const [id, state] of states) {
    const cursor = state.cursor
    if (isCaret(cursor) && canPlacePosition(cursor.anchor) && canPlacePosition(cursor.head)) {
      heldCarets.set(id, cursor)
    }

    let shownState = state
    if (heldCarets.has(id)) {
      shownState = { ...state, cursor: heldCarets.get(id) }
    }

    shownStates.set(id, shownState)
  }

  return shownStates
}

function withHeldCarets(
  awareness: Awareness,
  canPlacePosition: (position: unknown) => boolean,
): HeldAwareness {
  const heldCarets = new Map<number, Caret>()
  return {
    getStates() {
      return heldStates(awareness.getStates(), heldCarets, canPlacePosition)
    },
    getLocalState: () => awareness.getLocalState(),
    setLocalStateField: (field, value) => awareness.setLocalStateField(field, value),
    on: (event, listener) => awareness.on(event, listener),
    off: (event, listener) => awareness.off(event, listener),
  }
}

export function caretPosition(cursor: unknown) {
  if (!cursor || typeof cursor !== 'object') return null
  const rawAnchor = 'anchor' in cursor ? cursor.anchor : undefined
  const rawHead = 'head' in cursor ? cursor.head : undefined
  const anchor = sanitizePosition(rawAnchor)
  const head = sanitizePosition(rawHead)
  if (!anchor || !head) {
    return null
  }

  return {
    anchor,
    head,
  }
}

function sanitizePosition(raw: unknown) {
  if (!raw || typeof raw !== 'object') return null
  const type = 'type' in raw ? raw.type : undefined
  const tname = 'tname' in raw ? raw.tname : undefined
  const item = 'item' in raw ? raw.item : undefined
  const assoc = 'assoc' in raw ? raw.assoc : undefined
  const itemId = sanitizeItemId(item)
  const typeId = sanitizeItemId(type)
  if (itemId === undefined || typeId === undefined) {
    return null
  }

  const hasStrayName = tname !== undefined && tname !== null && typeof tname !== 'string'
  if (hasStrayName) {
    return null
  }

  const isUnanchored = !itemId && !typeId && typeof tname !== 'string'
  if (isUnanchored) {
    return null
  }

  return {
    type: typeId,
    tname: tname ?? null,
    item: itemId,
    assoc: typeof assoc === 'number' ? assoc : 0,
  }
}

function sanitizeItemId(raw: unknown) {
  if (raw === null || raw === undefined) {
    return null
  }

  if (typeof raw !== 'object' || !('client' in raw) || !('clock' in raw)) return undefined
  const { client, clock } = raw
  if (
    typeof client !== 'number' ||
    typeof clock !== 'number' ||
    !Number.isInteger(client) ||
    !Number.isInteger(clock)
  ) {
    return undefined
  }

  return { client, clock }
}
