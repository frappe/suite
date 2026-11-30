import type { AnyExtension } from '@tiptap/core'
import { ref, watch } from 'vue'

interface LiveSeat {
  push: () => void
  flush: () => void
  undo: () => void
  redo: () => void
  endStep: () => void
  holdsPosition: (id: string) => boolean
  bindText: (id: string, seedHtml: string | null | undefined) => LiveTextBinding
}

interface LiveTextBinding {
  extensions: AnyExtension[]
  seeded: boolean
}

let seat: LiveSeat | null = null
const pushAsked = ref(0)
const renames = new Map<string, string>()
let boundId: string | null = null
let applyBoundText: ((html: string | null) => void) | null = null
let textEditedHere = false
let lastTextChangeHere = false

watch(pushAsked, () => seat?.push(), { flush: 'pre' })

export const isLive = () => seat !== null

export function setLiveSeat(next: LiveSeat | null) {
  seat = next
  renames.clear()
  boundId = null
}

export function askLivePush() {
  pushAsked.value++
}

export const pushLiveNow = () => seat?.push()

export const flushLive = () => seat?.flush()

export const holdsPosition = (id: string) => seat?.holdsPosition(id) ?? false

export const undoLive = () => seat?.undo()

export const redoLive = () => seat?.redo()

export const endLiveStep = () => seat?.endStep()

export function rememberRenames(renamed: Map<string, string>) {
  for (const [from, to] of renamed) {
    renames.set(from, to)
  }

  if (boundId) {
    boundId = renamed.get(boundId) ?? boundId
  }
}

export const currentId = (id: string) => renames.get(id) ?? id

export const boundElementId = () => boundId

export const setBoundText = (html: string | null) => applyBoundText?.(html)

export function bindLiveText(
  id: string,
  seedHtml: string | null | undefined,
  applyText: (html: string | null) => void,
) {
  if (!seat) return null

  const { extensions, seeded } = seat.bindText(id, seedHtml)
  boundId = id
  applyBoundText = applyText
  textEditedHere = seeded
  lastTextChangeHere = seeded
  return extensions
}

export function unbindLiveText() {
  boundId = null
  applyBoundText = null
}

export const noteTextEdited = () => {
  textEditedHere = true
  lastTextChangeHere = true
}

export const noteTextReceived = () => {
  lastTextChangeHere = false
}

export const isTextEditedHere = () => textEditedHere

export const wasLastTextChangeHere = () => lastTextChangeHere
