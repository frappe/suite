import { computed, shallowRef, watch } from 'vue'

import {
  discardDraftCopy,
  draftFromCopy,
  isDraftOpen,
  takeOverDraft,
  useReopenDraft,
} from '@/apps/mail/composables/useDraftRecovery'
import type { Thread } from '@/apps/mail/types'
import { raiseToast } from '@/apps/mail/utils'
import { useDiscardingDrafts } from '@/apps/mail/utils/composables'
import {
  draftCopiesVersion,
  draftCopyKeysHeldElsewhere,
  listDraftCopies,
  writeDraftCopy,
  type DraftCopy,
} from '@/apps/mail/utils/draftCopies'

type Row = Pick<Thread, 'account' | 'draft_ids'>

export const useUnsavedDrafts = ({
  user,
  accounts,
  rows,
}: {
  user: () => string | undefined
  accounts: () => string[]
  rows: () => Row[]
}) => {
  const { isHeld } = useDiscardingDrafts()
  const reopenDraft = useReopenDraft()
  const copies = shallowRef<DraftCopy[]>([])
  watch(
    [draftCopiesVersion, user],
    async ([version, name]) => {
      const elsewhere = await draftCopyKeysHeldElsewhere()
      if (version !== draftCopiesVersion.value || name !== user()) return
      copies.value = name ? listDraftCopies(name).filter(({ key }) => !elsewhere.has(key)) : []
    },
    { immediate: true },
  )

  const unsaved = computed(() =>
    copies.value.filter(
      (copy) =>
        accounts().includes(copy.account) && !isDraftOpen(copy.key) && !copy.ids.some(isHeld),
    ),
  )
  const isDraftIn = (row: Row, copy: DraftCopy) =>
    (row.account ?? accounts()[0]) === copy.account &&
    copy.ids.some((id) => row.draft_ids.includes(id))

  return {
    unsavedIn: (row: Row) => unsaved.value.find((copy) => isDraftIn(row, copy)),
    unlisted: computed(() =>
      unsaved.value.filter((copy) => !rows().some((row) => isDraftIn(row, copy))),
    ),
    reopen: (copy: DraftCopy) => void reopenDraft(draftFromCopy(copy)),
    discard: (copy: DraftCopy) => {
      takeOverDraft(copy.key)
      discardDraftCopy(copy)
      raiseToast(__('Draft discarded'), 'success', {
        label: __('Undo'),
        onClick: () => void writeDraftCopy(copy),
      })
    },
  }
}
