import { toast } from 'frappe-ui'
import { computed, ref, shallowRef } from 'vue'

import type { DocumentSession } from '@/apps/drive'
import type { DrawnSlide } from '@/apps/slides/collab/drawnDeck'
import type { StoreItem } from '@/apps/slides/collab/liveDeck'
import {
  discardCopy,
  downloadCopy,
  roomCopies,
  type RecoveryCopy,
} from '@/apps/slides/recovery/copies'
import { viewOnly } from '@/apps/slides/stores/presentation'
import { slides } from '@/apps/slides/stores/slide'
import type { LostAccess } from '@/platform/collab'
import { translate as __, translate } from '@/platform/translation'

import {
  discardRecovery,
  downloadRecovery,
  downloadSlides,
  keepRecovery,
  newestRecovery,
  readRecovery,
} from './recovery'

export interface RetainOptions {
  sticky?: boolean
}

interface RecoveryHost {
  isWritable: () => boolean
  isReadable: () => boolean
  load: () => Promise<void>
  loseAccess: (lost: LostAccess) => Promise<boolean>
  regainAccess: () => Promise<'editing' | 'reload' | 'held'>
  isKeptByRoom: () => boolean
  flatten: (element: StoreItem) => StoreItem
}

export function useUnsavedRecovery(
  session: DocumentSession,
  { isWritable, isReadable, load, loseAccess, regainAccess, isKeptByRoom, flatten }: RecoveryHost,
) {
  const hasRecovery = ref(readRecovery(session.nodeId).length > 0)
  const roomKept = shallowRef<RecoveryCopy[]>([])
  const canDownloadChanges = computed(() => hasRecovery.value || roomKept.value.length > 0)
  const fallbacks: { id: string; slides: unknown[] }[] = []
  void syncRoomKept()

  async function narrowed() {
    viewOnly.value = true
    const shown = liveSlides()
    const title = session.title.value
    const isUnsent = await loseAccess(isReadable() ? 'lost_edit' : 'lost_read')
    if (!isUnsent) {
      if (!isWritable()) {
        toast.warning(__('This presentation is now view only'))
      }

      return
    }

    toast.warning(__("Can't edit now. Unsaved changes are kept on this device."), {
      duration: Number.POSITIVE_INFINITY,
      action: { label: __('Download'), onClick: () => downloadSlides(shown, title) },
    })
  }

  async function widened() {
    const regained = await regainAccess()
    if (regained === 'held') {
      return
    }

    toast.info(__('You can edit this presentation again'))
    if (regained === 'reload') {
      void load()
    }
  }

  function retainRecovery({ sticky = !isWritable() }: RetainOptions = {}) {
    if (!slides.value?.length || isKeptByRoom()) {
      return true
    }

    try {
      const shown = liveSlides()
      fallbacks.push({ id: keepRecovery(session.nodeId, shown, { sticky }), slides: shown })
      hasRecovery.value = true
      return true
    } catch {
      return false
    }
  }

  function keepSticky(content: unknown[]) {
    keepRecovery(session.nodeId, content, { sticky: true })
    hasRecovery.value = true
  }

  function retainStickyOrOffer() {
    const copy = liveSlides()
    try {
      keepSticky(copy)
      return true
    } catch {
      const title = session.title.value
      toast.error(__('Could not keep your changes'), {
        duration: Number.POSITIVE_INFINITY,
        action: {
          label: __('Download'),
          onClick: () => downloadSlides(copy, title),
        },
      })
      return false
    }
  }

  function retainOrWarn() {
    const isKept = retainRecovery()
    if (!isKept) {
      toast.error(__('Could not keep your changes'))
    }

    return isKept
  }

  function syncHasRecovery() {
    hasRecovery.value = readRecovery(session.nodeId).length > 0
  }

  async function syncRoomKept() {
    roomKept.value = await roomCopies(session.nodeId)
    retireFallbacks()
  }

  function retireFallbacks() {
    if (!isKeptByRoom()) {
      return
    }

    const kept = new Set(roomKept.value.map((copy) => sortedJson(inStoreForm(copy.slides))))
    const twins = fallbacks.filter((fallback) => kept.has(sortedJson(fallback.slides)))
    if (!twins.length) {
      return
    }

    for (const twin of twins) {
      discardRecovery(session.nodeId, twin.id, twin)
      fallbacks.splice(fallbacks.indexOf(twin), 1)
    }

    syncHasRecovery()
  }

  function inStoreForm(drawn: unknown[]) {
    // SAFETY: the room's copies are read with `drawnSlides`, as `roomCopies` builds them
    return (drawn as DrawnSlide[]).map((slide) => ({
      ...slide,
      elements: slide.elements.map(flatten),
    }))
  }

  function newerRoomCopy() {
    const kept = roomKept.value[0]
    const page = newestRecovery(session.nodeId)
    const isNewer = !!kept && (!page || kept.savedAt.getTime() >= Date.parse(page.copy.savedAt))
    return isNewer ? kept : undefined
  }

  function liveSlides() {
    const copy: unknown = JSON.parse(JSON.stringify(slides.value))
    if (!Array.isArray(copy)) throw new Error('Live presentation copy must be an array')
    return copy
  }

  function downloadChanges() {
    const kept = newerRoomCopy()
    if (kept) {
      downloadCopy({ ...kept, title: session.title.value })
      return
    }

    const downloaded = downloadRecovery(session.nodeId, session.title.value)
    if (downloaded === 'none') {
      syncHasRecovery()
      toast.error(__('No recovery copy is kept for this presentation'))
    } else if (downloaded === 'unmarked') {
      toast.warning(__('Downloaded, but this device is full'))
    }
  }

  async function discardChanges() {
    const kept = newerRoomCopy()
    const shown = kept ? undefined : newestRecovery(session.nodeId)
    if (!window.confirm(translate("Discard your kept changes? This can't be undone."))) {
      return
    }

    try {
      if (kept) {
        await discardCopy(kept)
      } else if (shown) {
        discardRecovery(session.nodeId, shown.id, shown.copy)
      }
    } catch {
      toast.error(__('Could not discard the copy'))
      return
    }

    syncHasRecovery()
    await syncRoomKept()
    if (!isWritable()) {
      await load()
    }
  }

  return {
    canDownloadChanges,
    narrowed,
    widened,
    retainRecovery,
    retainStickyOrOffer,
    retainOrWarn,
    syncRoomKept,
    downloadChanges,
    discardChanges,
  }
}

function sortedJson(value: unknown) {
  return JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([left], [right]) => (left < right ? -1 : 1)))
      : item,
  )
}
