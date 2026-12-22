import { useEventListener } from '@vueuse/core'
import { toast } from 'frappe-ui'
import { ref, type Ref } from 'vue'
import { getState, type Doc, type ID } from 'yjs'

import type { DocumentSession } from '@/apps/drive'
import type { CollabRoom } from '@/platform/collab'
import { randomId } from '@/platform/random-id'
import { translate as __ } from '@/platform/translation'

import {
  dropDraft,
  isDiscarded,
  keepDraft,
  readDrafts,
  removedElsewhere,
  type CommentDraft,
} from './commentDrafts'
import { showError } from './errors'
import { WHOLE_DOCUMENT, type CommentAnchors } from './places'

export interface ShownDraft extends CommentDraft {
  isPosting: boolean
  isHeld: boolean
}

interface DraftOptions {
  session: Pick<DocumentSession, 'comments' | 'nodeId'>
  user: string
  room: () => CollabRoom | null
  refreshThreads: () => Promise<void>
  anchors?: CommentAnchors
}

function newDraft(anchor: string): ShownDraft {
  return {
    clientId: randomId(),
    anchor,
    text: '',
    isSent: false,
    isPosting: false,
    isHeld: false,
  }
}

function keepShownDraft(
  user: string,
  node: string,
  { clientId, anchor, text, isSent }: ShownDraft,
) {
  keepDraft(user, node, { clientId, anchor, text, isSent })
}

function restored(draft: CommentDraft): ShownDraft {
  return { ...draft, isPosting: false, isHeld: true }
}

function writtenDrafts(user: string, node: string) {
  const kept = readDrafts(user, node)
  const written = kept.filter((draft) => draft.text.trim())
  for (const draft of kept.filter((blank) => !written.includes(blank))) {
    dropDraft(user, node, draft.clientId)
  }

  return written.map(restored)
}

function hold(draft: ShownDraft) {
  draft.isHeld = true
}

function release(draft: ShownDraft) {
  draft.isHeld = false
}

function deviceDrafts(user: string, node: string) {
  const drafts = ref<ShownDraft[]>(writtenDrafts(user, node))
  followOtherTabs(user, node, drafts)

  return {
    drafts,
    hold,
    release,
    start(anchor: string) {
      const draft = newDraft(anchor)
      keepShownDraft(user, node, draft)
      drafts.value = [...drafts.value, draft]
    },
    write(draft: ShownDraft, text: string) {
      draft.text = text
      keepShownDraft(user, node, draft)
    },
    send(draft: ShownDraft) {
      draft.isSent = true
      keepShownDraft(user, node, draft)
    },
    discard(draft: ShownDraft) {
      dropDraft(user, node, draft.clientId)
      drafts.value = drafts.value.filter((shown) => shown.clientId !== draft.clientId)
    },
  }
}

function followOtherTabs(user: string, node: string, drafts: Ref<ShownDraft[]>) {
  useEventListener(window, 'storage', (event) => {
    const removed = removedElsewhere(user, node, event)
    drafts.value = drafts.value.filter((draft) => !removed.has(draft.clientId))
  })
}

async function hasSavedText(current: CollabRoom | null, items: ID[]) {
  if (current && !isInCopy(current.doc, items)) {
    toast.error(__("Comment not posted, as its text wasn't saved"))
    return false
  }

  const isSaved = await whenSaved(current, items)
  if (!isSaved) {
    toast.error(__("Comment not posted. It's kept on this device."))
    return false
  }

  return true
}

function isDraftKept(shown: ShownDraft[], user: string, node: string, draft: ShownDraft) {
  const isShown = shown.some((kept) => kept.clientId === draft.clientId)
  return isShown && !isDiscarded(user, node, draft.clientId)
}

export function useCommentDrafts({
  session,
  user,
  room,
  refreshThreads,
  anchors = WHOLE_DOCUMENT,
}: DraftOptions) {
  const list = deviceDrafts(user, session.nodeId)
  async function post(draft: ShownDraft, authorName?: string) {
    list.send(draft)
    draft.isPosting = true
    const thread = await postOnceSaved(draft, authorName)
    if (thread) {
      await refreshThreads()
      list.discard(draft)
    }

    draft.isPosting = false
    return thread
  }

  async function postOnceSaved(draft: ShownDraft, authorName?: string) {
    const isSaved = await hasSavedText(room(), anchors.ends(draft.anchor))
    if (!isSaved) {
      return null
    }

    if (!isDraftKept(list.drafts.value, user, session.nodeId, draft)) {
      return null
    }

    return sendDraft(session, draft, authorName)
  }

  return { ...list, post, quoteOf: anchors.quote, isWholeDocumentOnly: anchors === WHOLE_DOCUMENT }
}

async function sendDraft(session: DraftOptions['session'], draft: ShownDraft, authorName?: string) {
  try {
    const thread = await session.comments.create(
      draft.anchor,
      draft.text.trim(),
      authorName,
      draft.clientId,
    )
    return thread.name
  } catch (error) {
    if (error && typeof error === 'object' && 'type' in error && error.type === 'DriveConflict') {
      toast.error(__('Already posted with other words. Discard this one.'))
    } else {
      showError(error, __('Could not add the comment'))
    }

    return null
  }
}

function isInCopy(doc: Doc, items: ID[]) {
  return items.every((id) => getState(doc.store, id.client) > id.clock)
}

function whenSaved(room: CollabRoom | null, items: ID[]) {
  return new Promise<boolean>((resolve) => {
    if (!room) {
      resolve(!items.length)
      return
    }

    function check() {
      if (room!.isCommitted(items)) {
        settle(true)
      } else if (room!.status.stopReason) {
        settle(false)
      }
    }

    function settle(isSaved: boolean) {
      stopListening()
      room!.doc.off('update', check)
      resolve(isSaved)
    }

    const stopListening = room.onChange(check)
    room.doc.on('update', check)
    check()
  })
}
