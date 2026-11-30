import type { DocumentSession } from '@/apps/drive/client/session'
import type { DocumentPanel } from '@/apps/drive/client/types'
import { translate as __ } from '@/platform/translation'

import { nodeIcon, nodeIconTint } from '../../internal/icons'
import { copyLink } from '../share/shareFormat'

export type DocumentSaveState = 'clean' | 'saving' | 'unsaved' | 'failed'

export const PANEL_BUTTONS: Record<DocumentPanel, { label: string; icon: string }> = {
  comments: { label: 'Comments', icon: 'lucide-messages-square' },
  versions: { label: 'Versions', icon: 'lucide-history' },
}

export function documentTypeIcon(
  contentDoctype: string,
  title: string,
  mime: string | null = null,
): string[] {
  const node =
    contentDoctype === 'File'
      ? { kind: 'file', title, mime, content_doctype: null }
      : { kind: 'document', title, mime: null, content_doctype: contentDoctype }
  return [nodeIcon(node), nodeIconTint(node)]
}

export function starAction(session: Pick<DocumentSession, 'canStar' | 'isStarred' | 'setStarred'>) {
  if (!session.canStar.value) return []
  const starred = session.isStarred.value
  return [
    {
      label: starred ? __('Unstar') : __('Star'),
      icon: starred ? 'lucide-star-off' : 'lucide-star',
      onClick: () => void session.setStarred(!starred),
    },
  ]
}

export function copyLinkAction() {
  return {
    label: __('Copy link'),
    icon: 'lucide-link',
    onClick: () => void copyLink(window.location.pathname + window.location.search),
  }
}
