import type { DocumentSession } from '@/apps/drive'
import type { CollabRoom } from '@/platform/collab'
import { useSession } from '@/platform/session'

import type { CommentAnchors } from './places'
import { useCommentDrafts } from './useCommentDrafts'
import { useDocumentThreads } from './useDocumentThreads'
import { useThreadChanges } from './useThreadChanges'
import { rankMentionsFor } from './useUsers'

export type DocumentComments = ReturnType<typeof useDocumentComments>

interface CommentOptions {
  isShown: () => boolean
  isOpen: () => boolean
  room?: () => CollabRoom | null
  anchors?: CommentAnchors
}

export function useDocumentComments(
  session: Pick<DocumentSession, 'comments' | 'nodeId'>,
  { isShown, isOpen, room = () => null, anchors }: CommentOptions,
) {
  const { threads: readThreads, readAt, refresh } = useDocumentThreads(session, isShown, isOpen)
  const { threads, actions } = useThreadChanges({ session, readThreads, readAt, refresh })
  const drafts = useCommentDrafts({
    session,
    user: useSession().user.value?.id ?? 'Guest',
    room,
    refreshThreads: refresh,
    anchors,
  })
  rankMentionsFor(session.nodeId)
  return { threads, readAt, refresh, actions, drafts }
}
