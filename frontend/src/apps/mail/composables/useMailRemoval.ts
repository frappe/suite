import { type Ref } from 'vue'

import { userStore } from '@/apps/mail/stores/user'
import type { Mail, Thread } from '@/apps/mail/types'
import { afterLanding, raiseOptimisticToast } from '@/apps/mail/utils'
import { useUndo } from '@/apps/mail/utils/composables'

interface MailThreadInstance {
  removeMailFromView: (mailId: string) => { emptied: boolean; rollback: () => void }
}

interface MailRemovalOptions {
  row: (mail: Mail) => Thread | undefined
  mailThreadRef: Ref<MailThreadInstance | null>
  onEmptied: (mail: Mail) => void
  removeRow: (mail: Mail, thread?: Thread) => () => void
  afterForward?: () => void
}

export const useMailRemoval = ({
  row,
  mailThreadRef,
  onEmptied,
  removeRow,
  afterForward,
}: MailRemovalOptions) => {
  const { mailboxes } = userStore()
  const { setUndoAction, undo } = useUndo()

  const runMailRemoval = (
    mail: Mail,
    req: () => Promise<unknown>,
    success: string,
    opts: {
      undoReq?: () => Promise<unknown>
      undoSuccess?: string
      afterSuccess?: () => void
    } = {},
  ) => {
    const { emptied, rollback } = mailThreadRef.value?.removeMailFromView(mail.id) ?? {
      emptied: false,
      rollback: () => {},
    }

    const thread = row(mail)

    const dropFromRow = () => {
      if (!thread || thread.message_count <= 1) return () => {}
      thread.message_count -= 1
      return () => void (thread.message_count += 1)
    }

    let restoreFromRow = dropFromRow()

    let restoreRow: (() => void) | undefined
    if (emptied) {
      onEmptied(mail)
      restoreRow = removeRow(mail, thread)
    }

    const restoreUi = () => {
      rollback()
      restoreFromRow()
      restoreRow?.()
    }

    setUndoAction(undefined)
    const forwardPromise = (async () => {
      try {
        await req()
        mailboxes.refetch().catch(() => {})
        afterForward?.()
        opts.afterSuccess?.()
      } catch (error) {
        restoreUi()
        setUndoAction(undefined)
        throw error
      }
    })()

    if (!opts.undoReq) return raiseOptimisticToast(forwardPromise, { onClick: success })

    const { undoReq } = opts
    setUndoAction(
      afterLanding(forwardPromise, () => {
        restoreUi()
        setUndoAction(undefined)
        raiseOptimisticToast(
          undoReq()
            .then(() => mailboxes.refetch().catch(() => {}))
            .catch((error) => {
              mailThreadRef.value?.removeMailFromView(mail.id)
              restoreFromRow = dropFromRow()
              if (emptied) restoreRow = removeRow(mail, thread)
              throw error
            }),
          { onClick: opts.undoSuccess ?? success },
        )
      }),
    )
    raiseOptimisticToast(forwardPromise, { onClick: success }, undo)
  }

  return { runMailRemoval }
}
