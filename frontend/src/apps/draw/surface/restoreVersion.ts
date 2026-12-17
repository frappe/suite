import type { CollabRoom, RestoreResult } from '@/platform/collab'
import { noticeFor, type RestoreNotice } from '@/platform/collab/restoreNotices'
import { translate as __ } from '@/platform/translation'

import { restoreEdit } from '../collab/restore'
import { readVersionBody, versionState, type VersionState } from './versions'

export interface RestoringRoom extends Pick<CollabRoom, 'doc' | 'flush' | 'restoreVersion'> {
  readonly status: { readonly limits: { readonly state_max: number } | null }
}

const FLUSH_WAIT_MS = 10_000
const STATE_MAX = 4 * 2 ** 20

export async function restoreVersion(
  room: RestoringRoom,
  seq: number,
  bytes: Uint8Array,
  beforeEdit: () => void,
): Promise<RestoreNotice> {
  let found: VersionState
  try {
    found = versionState(await readVersionBody(bytes), room.status.limits?.state_max ?? STATE_MAX)
  } catch {
    found = { refused: 'unreadable' }
  }

  if ('refused' in found) {
    if (found.refused === 'too_large')
      return { isRestored: false, message: __('This version is too large to restore') }
    return { isRestored: false, message: __("This version can't be restored"), canDownload: true }
  }

  const { state } = found
  await withinFlushWait(room.flush())
  const result = await room.restoreVersion(seq, () => {
    beforeEdit()
    restoreEdit(room.doc, state)
  })
  return drawingNotice(result)
}

function drawingNotice(result: RestoreResult): RestoreNotice {
  if (result.outcome === 'unchanged')
    return { isRestored: true, message: __('The drawing already matches this version') }
  return noticeFor(result, 'document')
}

function withinFlushWait(work: Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const waited = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, FLUSH_WAIT_MS)
  })
  return Promise.race([work, waited]).finally(() => clearTimeout(timer))
}
