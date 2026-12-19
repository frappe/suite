import { toast } from 'frappe-ui'
import { computed, nextTick, shallowRef, watch, type Ref } from 'vue'

import type { ConvertedState } from '@/apps/drive'
import { slidesAdapter } from '@/apps/slides/collab/adapter'
import { elementText } from '@/apps/slides/collab/deck'
import { drawnSlides } from '@/apps/slides/collab/drawnDeck'
import {
  openLiveDeck,
  type LiveDeck,
  type LiveStep,
  type StoreItem,
  type StoreSlide,
} from '@/apps/slides/collab/liveDeck'
import { sharedPresence, slideOf } from '@/apps/slides/collab/livePresence'
import { liveTextExtensions } from '@/apps/slides/collab/liveText'
import { lastSelector, usePeopleSelecting } from '@/apps/slides/collab/peerOutlines'
import { resetGrowthBaseline } from '@/apps/slides/composables/useTextEditor'
import {
  cropSelectionToFitContent,
  resetFocus,
  activeElementIds as storeActiveIds,
  focusElementId as storeFocusId,
} from '@/apps/slides/stores/element'
import { jumpToElementsByIds, jumpToSlideByIndex } from '@/apps/slides/stores/historyMeta'
import {
  boundElementId,
  currentId,
  isTextEditedHere,
  rememberRenames,
  setBoundText,
  setLiveSeat,
} from '@/apps/slides/stores/liveDeck'
import {
  flattenNow,
  fontsLoadedFor,
  measureNow,
  slidesLength,
  transformElements,
} from '@/apps/slides/stores/presentation'
import {
  changeSlide,
  currentSlide,
  focusedSlide,
  setSlideIndex,
  slideIndex,
  slides,
} from '@/apps/slides/stores/slide'
import { holdShownSlide } from '@/apps/slides/stores/slideshow'
import {
  isRecoverable,
  openCollabRoom,
  type CollabRoom,
  type CollabSession,
  type LostAccess,
  type RoomPresence,
  type RoomStatus,
  type VersionRestored,
} from '@/platform/collab'
import { peopleOf, presenceColours } from '@/platform/collab/peers'
import type { RestoreNotice } from '@/platform/collab/restoreNotices'
import { translate as __ } from '@/platform/translation'

import { restoreVersion } from './restoreVersion'
import { saveFirst } from './saveFirst'
import type { RetainOptions } from './useUnsavedRecovery'

// SAFETY: the untyped element store holds the selected element ids
const activeElementIds = storeActiveIds as Ref<string[]>
// SAFETY: the untyped element store holds the id of the element being typed in, or null
const focusElementId = storeFocusId as Ref<string | null>
// SAFETY: the slide store holds what `drawnSlides` and the editor put there, each with a clientId and elements
const storeSlides = () => slides.value as StoreSlide[]

interface RoomHost {
  session: CollabSession
  mayEdit: () => boolean
  isPresenting: () => boolean
  retainRecovery: (options?: RetainOptions) => boolean
  retainStickyOrOffer: () => boolean
  onThreadsChanged: () => void
  onVersionRestored: (restored: VersionRestored) => void
  onAccessRefused: (reason: LostAccess) => void
  onCopyKept: () => void
}

function hasLostAccess(status: RoomStatus | null) {
  return status?.blockReason === 'lost_edit' || status?.blockReason === 'lost_read'
}

function allowsEditingIn(status: RoomStatus) {
  const hasStopped = status.saveState === 'failed' || status.blockReason === 'offline'
  return status.canWrite && !hasLostAccess(status) && !hasStopped
}

function isKeptNowhere(status: RoomStatus, isRecoveryKept: boolean) {
  return (
    status.unsentCount > 0 && (!status.isKeptOnDevice || status.hasCopyFailed) && !isRecoveryKept
  )
}

export function useConvertedRoom({
  session,
  mayEdit,
  isPresenting,
  retainRecovery,
  retainStickyOrOffer,
  onThreadsChanged,
  onVersionRestored,
  onAccessRefused,
  onCopyKept,
}: RoomHost) {
  const room = shallowRef<CollabRoom | null>(null)
  const status = shallowRef<RoomStatus | null>(null)
  const presence = shallowRef<RoomPresence | null>(null)
  const people = shallowRef<ReturnType<typeof peopleOf>>([])
  const slideOfUser = shallowRef<ReadonlyMap<string, string>>(new Map())
  const selectorOf = lastSelector(usePeopleSelecting(presence))
  let deck: LiveDeck | null = null
  let stopWatching = () => {}
  let isRecoveryKept = false
  let isClosed = false

  const allowsEditing = computed(() => !!status.value && allowsEditingIn(status.value))
  const saveState = computed(() => status.value?.saveState ?? 'clean')

  const sizes = new Map<string, { key: string; size: { width: number; height: number } }>()
  let isFontPending = false
  const waitingOnFonts = new Set<string>()

  function redrawWhenFontsLoad() {
    if (isFontPending) {
      return
    }

    isFontPending = true
    void document.fonts.ready.then(() => {
      deck?.push()
      isFontPending = false
      waitingOnFonts.clear()
      deck?.redraw()
      void resetGrowthBaseline()
    })
  }

  function waitsOnFonts(element: StoreItem) {
    if (document.fonts.status === 'loading' && !fontsLoadedFor(element)) {
      waitingOnFonts.add(element.id)
      redrawWhenFontsLoad()
    }

    return waitingOnFonts.has(element.id)
  }

  function flatten(element: StoreItem) {
    return flattenNow(element, measured)
  }

  function measured(element: StoreItem) {
    const key = `${element.width}|${element.lineHeight}|${element.content}`
    const known = sizes.get(element.id)
    if (known?.key === key) {
      return known.size
    }

    const size = measureNow(element)
    if (waitsOnFonts(element)) {
      return size
    }

    sizes.set(element.id, { key, size })
    return size
  }

  function canWrite() {
    return mayEdit() && allowsEditing.value && !isPresenting()
  }

  function keepShownSlide(previous: StoreSlide[]) {
    const total = slides.value.length
    slidesLength.value = total
    if (total) {
      const at = slideIndex.value ?? 0
      const shown = previous[at]
      const kept = slides.value.findIndex(({ clientId }) => clientId === shown?.clientId)
      if (kept === -1 && shown && isPresenting()) {
        holdShownSlide(shown)
      }

      const last = isPresenting() ? total : total - 1
      const next = kept === -1 ? Math.min(at, last) : kept
      if (next !== at && isPresenting()) {
        setSlideIndex(next + 1)
      } else if (next !== at) {
        changeSlide(next, focusedSlide.value != null)
      }
    }

    const present = new Set(
      storeSlides()
        .flatMap(({ elements }) => elements)
        .map(({ id }) => id),
    )
    if (activeElementIds.value.some((id: string) => !present.has(id))) {
      activeElementIds.value = activeElementIds.value.filter((id: string) => present.has(id))
    }

    nextTick(() => {
      if (activeElementIds.value.length) {
        cropSelectionToFitContent(activeElementIds.value)
      }
    })

    if (focusElementId.value && !present.has(focusElementId.value)) {
      focusElementId.value = null
    }
  }

  function applyRenames(renames: Map<string, string>) {
    rememberRenames(renames)
    activeElementIds.value = activeElementIds.value.map((id: string) => renames.get(id) ?? id)
    if (focusElementId.value) {
      focusElementId.value = renames.get(focusElementId.value) ?? focusElementId.value
    }
  }

  function showStep({ direction, isBlocked, slideId, elementIds }: LiveStep) {
    if (isBlocked) {
      toast.warning(
        direction === 'undo'
          ? __('Could not undo: a co-editor changed this')
          : __('Could not redo: a co-editor changed this'),
      )
    }

    const index = slides.value.findIndex(({ clientId }) => clientId === slideId)
    if (index !== -1) {
      jumpToSlideByIndex(index, true)
    }

    jumpToElementsByIds(elementIds)
  }

  function keepDeletedText(id: string) {
    if (!isTextEditedHere()) {
      return
    }

    if (!retainStickyOrOffer()) {
      return
    }

    const name = selectorOf(id)
    toast.warning(
      name
        ? __('{0} deleted this element. Your text is in a recovery copy.', [name])
        : __('A co-editor deleted this element. Your text is in a recovery copy.'),
    )
  }

  function seat(liveRoom: CollabRoom) {
    const { doc } = liveRoom
    const shared = sharedPresence(liveRoom.presence!)
    deck = openLiveDeck(doc, {
      slides: storeSlides,
      flatten,
      boundElementId,
      isSelected: (id) =>
        activeElementIds.value.includes(id) || currentSlide.value?.clientId === id,
      setBoundText,
      canWrite,
      restoreRev: () => liveRoom.status.restoreRev,
      fontsPending: waitsOnFonts,
      onRenamed: applyRenames,
      onMerged: keepShownSlide,
      onStep: showStep,
      onBoundDeleted: keepDeletedText,
    })
    const liveDeck = deck
    setLiveSeat({
      push: () => liveDeck.push(),
      flush: () => {
        liveDeck.push()
        void liveRoom.flush()
      },
      undo: () => liveDeck.undo(),
      redo: () => liveDeck.redo(),
      endStep: () => liveDeck.endStep(),
      holdsPosition: liveDeck.holdsPosition,
      bindText(id, seedHtml) {
        const isEmpty = !elementText(doc, id)?.length
        const seeded = isEmpty && !!seedHtml && canWrite()
        if (seeded) {
          liveDeck.seedText(id, seedHtml)
        }

        const fragment = elementText(doc, id)
        if (!fragment) {
          return { extensions: [], seeded: false }
        }

        return {
          extensions: liveTextExtensions(fragment, shared.textPresence, liveDeck.undoManager),
          seeded,
        }
      },
    })
    presence.value = liveRoom.presence
    const roomPresence = liveRoom.presence!
    const readPeople = () => {
      people.value = peopleOf(roomPresence.peers, presenceColours(roomPresence))
    }
    const readSlides = () => {
      const states = roomPresence.awareness.getStates()
      const slides = new Map<string, string>()
      for (const peer of roomPresence.peers) {
        const slide = slideOf(states.get(peer.pid)?.cursor)
        if (slide) slides.set(peer.user, slide)
      }
      slideOfUser.value = slides
    }
    readPeople()
    readSlides()
    const stopPeople = roomPresence.onChange(() => {
      readPeople()
      readSlides()
    })
    roomPresence.awareness.on('change', readSlides)
    const stopSlide = watch(
      (): string | null => {
        const id: unknown = currentSlide.value?.clientId
        return typeof id === 'string' ? id : null
      },
      (id) => shared.publishSlide(id),
      { immediate: true },
    )
    const stopRestores = liveRoom.onChange(() => liveDeck.followRestore())
    const stopRepair = watch(canWrite, (writable) => {
      if (writable) {
        liveDeck.pull()
      }
    })
    const stopSelection = watch(
      activeElementIds,
      (ids: string[]) => {
        if (canWrite()) {
          shared.publishSelection(ids.map(currentId))
        }
      },
      { immediate: true },
    )
    return () => {
      stopPeople()
      stopSlide()
      roomPresence.awareness.off('change', readSlides)
      slideOfUser.value = new Map()
      people.value = []
      stopRestores()
      stopRepair()
      stopSelection()
      liveDeck.stop()
      setLiveSeat(null)
      presence.value = null
      deck = null
    }
  }

  function retainStopped() {
    return retainRecovery({ sticky: true })
  }

  function syncStatus(liveRoom: CollabRoom) {
    const liveStatus = liveRoom.status
    if (liveStatus.isReopenNeeded) {
      if (isKeptNowhere(liveStatus, isRecoveryKept)) {
        isRecoveryKept = retainStopped()
      }

      if (!isKeptNowhere(liveStatus, isRecoveryKept)) {
        void rebuild(liveRoom)
        return
      }
    }

    const { blockReason } = liveStatus
    const hasStopped =
      liveStatus.saveState === 'failed' || (blockReason && !isRecoverable(blockReason))
    if (hasStopped && isKeptNowhere(liveStatus, isRecoveryKept)) {
      isRecoveryKept = retainStopped()
    }

    const isRefused = hasLostAccess(liveStatus) && !hasLostAccess(status.value)
    const isCopyKept = liveStatus.keptCopyCount > (status.value?.keptCopyCount ?? 0)
    status.value = liveStatus
    if (isRefused && (blockReason === 'lost_edit' || blockReason === 'lost_read')) {
      onAccessRefused(blockReason)
    }

    if (isCopyKept) {
      onCopyKept()
    }
  }

  async function openRoom(isStale: () => boolean) {
    const opened = await openCollabRoom({
      session,
      adapter: slidesAdapter,
      onThreadsChanged,
      onVersionRestored,
    })
    if (opened.state !== 'live') {
      return false
    }

    const liveRoom = opened.room
    await transformElements(drawnSlides(liveRoom.doc).flatMap(({ elements }) => elements))
    if (isClosed || isStale()) {
      void liveRoom.close()
      return true
    }

    room.value = liveRoom
    isRecoveryKept = false
    status.value = liveRoom.status
    const leaveSeat = seat(liveRoom)
    const stopStatus = liveRoom.onChange(() => syncStatus(liveRoom))
    stopWatching = () => {
      stopStatus()
      leaveSeat()
    }
    syncStatus(liveRoom)
    return true
  }

  async function saveBeforeVersion() {
    if (room.value) {
      await saveFirst(room.value)
    }
  }

  async function loseAccess(lost: LostAccess) {
    try {
      await room.value?.loseAccess(lost)
    } catch (error) {
      console.error(error)
    }

    return !!room.value?.status.unsentCount
  }

  async function regainAccess() {
    const liveRoom = room.value
    if (!liveRoom) {
      return 'reload'
    }

    if (!mayEdit()) {
      return 'held'
    }

    await liveRoom.regainAccess(mayEdit)
    if (allowsEditing.value) {
      return 'editing'
    }

    return isKeptNowhere(liveRoom.status, isRecoveryKept) ? 'held' : 'reload'
  }

  function isKeptByRoom() {
    return !!status.value && status.value.keptCopyCount > 0 && !status.value.hasCopyFailed
  }

  function leave() {
    resetFocus()
    deck?.push()
    stopWatching()
    stopWatching = () => {}
    const old = room.value
    room.value = null
    status.value = null
    return old
  }

  async function rebuild(oldRoom: CollabRoom) {
    if (room.value !== oldRoom) return

    leave()
    await nextTick()
    await oldRoom.close()
    if (!isClosed) {
      await openRoom(() => false)
    }
  }

  async function open(isStale: () => boolean) {
    void leave()?.close()
    slides.value = []
    return openRoom(isStale)
  }

  function close() {
    isClosed = true
    void leave()?.close()
  }

  async function restore(
    seq: number,
    bytes: Uint8Array,
    convert: () => Promise<ConvertedState>,
  ): Promise<RestoreNotice> {
    const liveRoom = room.value
    const liveDeck = deck
    if (!liveRoom || !liveDeck) {
      return { isRestored: false, message: __('Could not restore the version') }
    }

    liveDeck.push()
    return restoreVersion(liveRoom, seq, bytes, liveDeck.forgetSteps, convert)
  }

  function fillBlank(layout: StoreSlide) {
    return deck?.fillBlank(layout) ?? false
  }

  return {
    allowsEditing,
    saveState,
    presence,
    people,
    slideOfUser,
    open,
    close,
    restore,
    fillBlank,
    saveBeforeVersion,
    loseAccess,
    regainAccess,
    isKeptByRoom,
    flatten,
  }
}
