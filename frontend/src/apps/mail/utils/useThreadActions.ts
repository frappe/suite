import { Checkbox } from 'frappe-ui'
import { Icon } from 'frappe-ui/experimental'
import { computed, h, ref, type ComputedRef, type Ref } from 'vue'
import { useRouter } from 'vue-router'

import { api, useMutation, type InputOf } from '@/api'
import { closeComposeWindowFor } from '@/apps/mail/composables/useComposeWindow'
import { useMailRemoval } from '@/apps/mail/composables/useMailRemoval'
import { useScreener } from '@/apps/mail/composables/useScreener'
import { FOLDER_ICON_COLOR_MAP } from '@/apps/mail/constants'
import { userStore, type MailboxRole } from '@/apps/mail/stores/user'
import type { Mail, Mailbox, MailCopy, Thread } from '@/apps/mail/types'
import {
  afterLanding,
  afterUndoing,
  commitAfterUndo,
  getIcon,
  raiseOptimisticToast,
  raisePromiseToast,
  undoOnClick,
  type ToastTiming,
} from '@/apps/mail/utils'
import { useDiscardingDrafts, useUndo } from '@/apps/mail/utils/composables'
import { folderTicks } from '@/apps/mail/utils/folderTicks'
import { canMoveToMailbox, commonMailboxIds } from '@/apps/mail/utils/mailboxTargets'
import { mailCopies, mailCopyIds, mailCopyNames, threadStarIds } from '@/apps/mail/utils/mailCopies'
import { isReceived } from '@/apps/mail/utils/receivedMail'
import { resnooze, type Waited } from '@/apps/mail/utils/resnooze'
import { snoozedMessage } from '@/apps/mail/utils/snoozeTimes'
import { closeThreadNotifications } from '@/apps/mail/utils/threadNotifications'
import { translate as __ } from '@/platform/translation'

type SetSeenParams = {
  0?: string[]
  1?: string[]
}
interface MailThreadInstance {
  syncFlagged: (ids: string[], flagged: boolean) => void
  syncMailboxMembership: (mailboxId: string, isMember: boolean) => void
  removeMailFromView: (mailId: string) => {
    emptied: boolean
    rollback: () => void
  }
}

export const folderIcon = (
  mailbox: Parameters<typeof getIcon>[0] & { color?: keyof typeof FOLDER_ICON_COLOR_MAP | null },
) =>
  h(Icon, {
    name: getIcon(mailbox),
    class: mailbox.color ? FOLDER_ICON_COLOR_MAP[mailbox.color] : undefined,
  })

export const deleteForeverOptions = (count: number, onConfirm: () => void) => ({
  title:
    count === 1
      ? __('Delete this conversation forever?')
      : __('Delete {0} conversations forever?', [count]),
  message:
    count === 1
      ? __('Its messages in this folder are deleted permanently. This can’t be undone.')
      : __('Their messages in this folder are deleted permanently. This can’t be undone.'),
  icon: 'lucide-alert-triangle',
  theme: 'red' as const,
  actions: [
    { label: __('Cancel'), variant: 'subtle' as const },
    {
      label: __('Delete Forever'),
      variant: 'solid' as const,
      theme: 'red' as const,
      onClick: onConfirm,
    },
  ],
})

export function useThreadActions(deps: {
  rows: ComputedRef<Thread[]>
  mailbox: ComputedRef<string>
  threadID: ComputedRef<string>
  selections: Ref<string[]>
  mailThreadRef: Ref<MailThreadInstance | null>
  resetThreads: (reloadMailboxes?: boolean, mailboxRoles?: MailboxRole[]) => void
  syncAfterAction: () => void
  removeThreadsFromList: (threadIds: string[]) => Thread[]
  restoreThreadsToList: (threads: Thread[], inverted?: Promise<unknown>) => void
  refillIfEmpty: () => void
  goToMailbox: () => void
  goToNextThreadOrMailbox: (excludedThreads?: string[]) => void
}) {
  const {
    rows,
    mailbox,
    threadID,
    selections,
    mailThreadRef,
    resetThreads,
    syncAfterAction,
    removeThreadsFromList,
    restoreThreadsToList,
    refillIfEmpty,
    goToMailbox,
    goToNextThreadOrMailbox,
  } = deps
  const store = userStore()
  const router = useRouter()
  const { mailboxes } = store
  const { setUndoAction, retireUndoAction, undo } = useUndo()
  const { holdDraft, releaseDraft } = useDiscardingDrafts()
  const screener = useScreener()

  const selectedRows = computed<Thread[]>(() =>
    (rows.value ?? []).filter((t: Thread) => selections.value.includes(t.thread_id)),
  )

  const threadMails = (threadIds: string[]): MailCopy[] => {
    const items = (rows.value ?? []).filter((t: Thread) => threadIds.includes(t.thread_id))
    if (mailbox.value === 'search') return items
    return items.flatMap((t: Thread) => (t.messages ?? []).flatMap(mailCopies))
  }
  const allMailIds = (threadIds: string[]): string[] => threadMails(threadIds).map((m) => m.id)

  const closeComposeWindowHolding = (threadIds: string[]) =>
    closeComposeWindowFor(allMailIds(threadIds))

  const currentMailboxMails = (threadIds: string[]): MailCopy[] => {
    const mails = threadMails(threadIds)
    if (mailbox.value === 'search') return mails
    const ids =
      mailbox.value === 'starred'
        ? (mailboxes.data ?? []).filter((m) => m.role !== 'trash').map((m) => m.id)
        : [mailbox.value]
    return mails.filter((m) => m.mailboxes.some((mb) => ids.includes(mb.mailbox_id)))
  }
  const setSeen = useMutation(api.mail.messages.seen)
  async function setSeenSubmit({ ids, seen }: { ids: string[]; seen: boolean }) {
    const input: InputOf<typeof api.mail.messages.seen> = {
      account: store.accountId,
      ids,
      seen,
    }
    await setSeen.run(input)
    await mailboxes.refetch().catch(() => {})
  }

  const setFlagged = useMutation(api.mail.messages.flag)
  async function setFlaggedSubmit({ ids, flagged }: { ids: string[]; flagged: boolean }) {
    const input: InputOf<typeof api.mail.messages.flag> = {
      account: store.accountId,
      ids,
      flagged,
    }
    await setFlagged.run(input)
  }

  const fileMails = useMutation(api.mail.messages.file)
  const snoozeMails = useMutation(api.mail.messages.snooze)
  const unsnoozeMails = useMutation(api.mail.messages.unsnooze)
  const fileMailsSubmit = (input: Omit<InputOf<typeof api.mail.messages.file>, 'account'>) => {
    const account = store.accountId
    return afterUndoing(() => fileMails.run({ account, ...input }))
  }

  const moveToOptions = computed(() => {
    const filedIn = commonMailboxIds(selectedRows.value)
    return mailboxes.data
      ?.filter((m) => canMoveToMailbox(m.id, filedIn, store.mailboxIds))
      .map((m) => ({
        label: m._name,
        icon: folderIcon(m),
        onClick: () =>
          handleMoveThreads({
            [m.id]: selections.value,
          }),
      }))
  })
  const showMoveTo = computed(
    () =>
      !!selections.value.length &&
      mailbox.value !== store.mailboxIds.drafts &&
      !!moveToOptions.value?.length,
  )
  const addMails = useMutation(api.mail.messages.addToFolder)
  async function addMailsSubmit({ ids, mailbox_id }: { ids: string[]; mailbox_id: string }) {
    const input: InputOf<typeof api.mail.messages.addToFolder> = {
      account: store.accountId,
      ids,
      mailbox_id,
    }
    await afterUndoing(() => addMails.run(input))
  }
  const removeMails = useMutation(api.mail.messages.removeFromFolder)
  async function removeMailsSubmit({ ids, mailbox_id }: { ids: string[]; mailbox_id: string }) {
    const input: InputOf<typeof api.mail.messages.removeFromFolder> = {
      account: store.accountId,
      ids,
      mailbox_id,
    }
    await afterUndoing(() => removeMails.run(input))
  }

  type MailSnapshot = {
    id: string
    mailbox_ids: string[]
    junk: 0 | 1
  }
  const setMailsMailboxes = useMutation(api.mail.messages.setFolders)
  async function setMailsMailboxesSubmit({
    mails,
    screen_action,
  }: {
    mails: MailSnapshot[]
    screen_action?: string | null
  }) {
    const input: InputOf<typeof api.mail.messages.setFolders> = {
      account: store.accountId,
      mails,
      screen_action,
    }
    await setMailsMailboxes.run(input)
  }
  const showFolders = computed(
    () =>
      !!selections.value.length &&
      ![
        'search',
        'starred',
        store.mailboxIds.junk,
        store.mailboxIds.trash,
        store.mailboxIds.drafts,
      ].includes(mailbox.value),
  )
  const folderOptions = computed(() => {
    if (!showFolders.value) return []
    const folders = (mailboxes.data ?? []).filter(
      (m) => !m.role || ['inbox', 'archive'].includes(m.role),
    )
    const ticks = folderTicks(
      selections.value.map((id) => threadMails([id])),
      folders.map((m) => m.id),
    )
    return folders.map((m, i) => {
      const { ticked, removable } = ticks[i]
      const blocked = ticked === 'all' && !removable
      return {
        label: m._name,
        slots: {
          prefix: () =>
            h(Checkbox, {
              modelValue: ticked === 'all',
              indeterminate: ticked === 'some',
              disabled: blocked,
              class: 'pointer-events-none',
            }),
        },
        disabled: blocked,
        keepOpen: true,
        onClick: (event?: Event) => {
          event?.preventDefault()
          if (blocked) return
          if (ticked === 'all') handleRemoveThreadsFromMailbox(m.id, selections.value)
          else void handleAddThreadsToMailbox(m.id, selections.value)
        },
      }
    })
  })
  const mailboxEntry = (mailboxId: string): Mailbox | null => {
    const mb = mailboxes.data?.find((m) => m.id === mailboxId)
    return mb
      ? {
          mailbox: mb.name,
          mailbox_id: mb.id,
          mailbox_name: mb._name,
        }
      : null
  }

  const syncListMailboxMembership = (mailboxId: string, threadIds: string[], add: boolean) => {
    const entry = mailboxEntry(mailboxId)
    if (!entry) return
    const apply = (item: { mailboxes: Mailbox[] }) => {
      if (add) {
        if (!item.mailboxes.some((m) => m.mailbox_id === mailboxId))
          item.mailboxes.push({
            ...entry,
          })
      } else if (item.mailboxes.length > 1) {
        item.mailboxes = item.mailboxes.filter((m) => m.mailbox_id !== mailboxId)
      }
    }
    rows.value
      ?.filter((t: Thread) => threadIds.includes(t.thread_id))
      .forEach((t: Thread) => {
        apply(t)
        t.messages?.forEach(apply)
      })
  }

  const addThreadsToMailbox = (mailboxId: string, threadIds: string[], isUndo = false) => {
    const mailboxName = mailboxes.data?.find((m) => m.id === mailboxId)?._name

    const applyAdd = () => {
      syncListMailboxMembership(mailboxId, threadIds, true)
      if (threadID.value && threadIds.includes(threadID.value))
        mailThreadRef.value?.syncMailboxMembership(mailboxId, true)
    }
    const revertAdd = () => {
      syncListMailboxMembership(mailboxId, threadIds, false)
      if (threadID.value && threadIds.includes(threadID.value))
        mailThreadRef.value?.syncMailboxMembership(mailboxId, false)
    }
    const toInboxOrArchive = [store.mailboxIds.inbox, store.mailboxIds.archive].includes(mailboxId)
    const mailIds = threadMails(threadIds)
      .filter((m) => !m.draft && (!toInboxOrArchive || isReceived(m, store.mailboxIds.sent)))
      .map((m) => m.id)
    if (!mailIds.length) return
    applyAdd()

    setUndoAction(undefined)
    const forward = (async () => {
      try {
        await addMailsSubmit({
          ids: mailIds,
          mailbox_id: mailboxId,
        })
      } catch (error) {
        revertAdd()
        if (!isUndo) setUndoAction(undefined)
        throw error
      }
      syncAfterAction()
    })()
    if (isUndo) {
      const success =
        threadIds.length === 1 ? __('Conversation added back') : __('Conversations added back')
      return raiseOptimisticToast(forward, { onClick: success })
    }

    setUndoAction(
      afterLanding(forward, () => handleRemoveThreadsFromMailbox(mailboxId, threadIds, true)),
    )
    const success =
      threadIds.length === 1
        ? __('Conversation added to {0}', [mailboxName])
        : __('Conversations added to {0}', [mailboxName])
    raiseOptimisticToast(forward, { onClick: success }, undo)
    return forward.then(
      () => true,
      () => false,
    )
  }
  const handleRemoveThreadsFromMailbox = (
    mailboxId: string,
    threadIds: string[],
    isUndo = false,
  ) => {
    const isRemovable = (m: MailCopy) =>
      m.mailboxes.length > 1 && m.mailboxes.some((mb) => mb.mailbox_id === mailboxId)
    const threadIdsToBeUpdated = threadIds.filter((threadId) =>
      threadMails([threadId]).some(isRemovable),
    )

    const isCurrentMailbox = mailboxId === mailbox.value
    const ids = threadMails(threadIdsToBeUpdated)
      .filter(isRemovable)
      .map((m) => m.id)
    let removedThreads: Thread[] = []
    const applyRemove = () => {
      if (isCurrentMailbox) {
        if (threadID.value && threadIdsToBeUpdated.includes(threadID.value))
          goToNextThreadOrMailbox(threadIdsToBeUpdated)
        removedThreads = removeThreadsFromList(threadIdsToBeUpdated)
      } else {
        syncListMailboxMembership(mailboxId, threadIdsToBeUpdated, false)
        if (threadID.value && threadIdsToBeUpdated.includes(threadID.value))
          mailThreadRef.value?.syncMailboxMembership(mailboxId, false)
      }
    }
    const revertRemove = () => {
      if (isCurrentMailbox) {
        if (removedThreads.length) restoreThreadsToList(removedThreads)
      } else {
        syncListMailboxMembership(mailboxId, threadIdsToBeUpdated, true)
        if (threadID.value && threadIdsToBeUpdated.includes(threadID.value))
          mailThreadRef.value?.syncMailboxMembership(mailboxId, true)
      }
    }
    applyRemove()

    setUndoAction(undefined)
    const forward = (async () => {
      try {
        await removeMailsSubmit({
          ids,
          mailbox_id: mailboxId,
        })
      } catch (error) {
        revertRemove()
        if (!isUndo) setUndoAction(undefined)
        throw error
      }
      syncAfterAction()
      refillIfEmpty()
    })()
    const mailboxName = mailboxes.data?.find((m) => m.id === mailboxId)?._name
    const success =
      threadIdsToBeUpdated.length === 1
        ? __('Conversation removed from {0}', [mailboxName])
        : __('Conversations removed from {0}', [mailboxName])

    if (isUndo) return raiseOptimisticToast(forward, { onClick: success })

    setUndoAction(
      afterLanding(forward, () => void addThreadsToMailbox(mailboxId, threadIdsToBeUpdated, true)),
    )
    raiseOptimisticToast(forward, { onClick: success }, undo)
  }
  const showJunkOrDeleteThreads = ref(false)
  const threadsToBeDeleted = ref<string[]>([])

  const isDraftsList = computed(() => mailbox.value === store.mailboxIds.drafts)
  const junkOrDeleteThreads = (threadIDs: string[], isJunk: boolean) => {
    if (!threadIDs?.length) return
    if (isJunk)
      return handleSetSpamStatus({
        1: threadIDs,
      })
    if (isDraftsList.value) return discardDrafts(threadIDs)
    threadsToBeDeleted.value = threadIDs
    showJunkOrDeleteThreads.value = true
  }
  const handleDeleteConfirmed = () => {
    handleDeleteThreads(threadsToBeDeleted.value)
    showJunkOrDeleteThreads.value = false
  }
  const junkOrDeleteThreadsOptions = computed(() =>
    deleteForeverOptions(threadsToBeDeleted.value.length, handleDeleteConfirmed),
  )
  const bulkDelete = useMutation(api.mail.messages.delete)
  async function bulkDeleteSubmit({ names }: { names: string[] }) {
    const input: InputOf<typeof api.mail.messages.delete> = {
      names,
    }
    await afterUndoing(() => bulkDelete.run(input))
  }

  const handleSuccessAndRemoveFromList = (
    thread_ids: string[] | SetSeenParams,
    excludeCommonMailboxes: boolean = true,
  ): Thread[] => {
    if (excludeCommonMailboxes && ['search', 'starred'].includes(mailbox.value)) {
      resetThreads()
      return []
    }
    if (!Array.isArray(thread_ids)) thread_ids = Object.values(thread_ids).flat()
    if (threadID.value && thread_ids.includes(threadID.value)) goToNextThreadOrMailbox(thread_ids)
    const removed = removeThreadsFromList(thread_ids)
    syncAfterAction()
    return removed
  }
  const handleSetSeen = (threadIDs: SetSeenParams, silent = false, mailIds?: string[]) => {
    const seen = Object.keys(threadIDs)[0] === '1'
    const selectedThreads = Object.values(threadIDs).flat()
    if (seen) closeThreadNotifications(router, store.accountId, selectedThreads)
    if (
      !mailIds &&
      selectedThreads.every(
        (thread_id) =>
          rows.value?.find((t: Thread) => t.thread_id === thread_id)?.seen === (seen ? 1 : 0),
      )
    )
      return

    const seenSnapshot = (rows.value ?? [])
      .filter((t: Thread) => selectedThreads.includes(t.thread_id))
      .map((t: Thread) => ({
        thread: t,
        prev: t.seen,
        messages: (t.messages ?? []).map((m) => ({
          message: m,
          prev: m.seen,
        })),
      }))
    seenSnapshot.forEach(({ thread }) => {
      thread.seen = seen ? 1 : 0
      thread.messages?.forEach((message) => (message.seen = seen ? 1 : 0))
    })
    const rollback = () =>
      seenSnapshot.forEach(({ thread, prev, messages }) => {
        thread.seen = prev
        messages.forEach(({ message, prev }) => (message.seen = prev))
      })
    if (!seen && threadID.value && selectedThreads.includes(threadID.value)) goToMailbox()

    const ids = mailIds ?? allMailIds(selectedThreads)

    if (silent)
      return void setSeenSubmit({
        ids,
        seen,
      }).catch(() => rollback())

    const success =
      selectedThreads.length === 1
        ? __('Conversation marked as {0}', [seen ? __('read') : __('unread')])
        : __('Conversations marked as {0}', [seen ? __('read') : __('unread')])
    raiseOptimisticToast(
      setSeenSubmit({
        ids,
        seen,
      }).catch((error) => {
        rollback()
        throw error
      }),
      { onClick: success },
    )
  }

  const handleSyncUnseen = (ids: string[]) => {
    rows.value?.forEach((thread: Thread) => {
      if (!thread.messages?.length) {
        if (ids.includes(thread.id)) thread.seen = 0
        return
      }
      let changed = false
      thread.messages.forEach((message) => {
        if (ids.includes(message.id)) {
          message.seen = 0
          changed = true
        }
      })
      if (changed) thread.seen = 0
    })
  }
  const setFlaggedByThreadIDs = (threadIDs: string[], flagged: boolean) => {
    setUndoAction(undefined)
    const touched = rows.value.filter((t: Thread) => threadIDs.includes(t.thread_id))
    const ids = touched.flatMap((thread: Thread) => threadStarIds(thread, flagged))
    void setFlaggedSubmit({
      ids,
      flagged,
    }).catch(() => {})
    if (flagged)
      screener.acceptWithUndo(
        touched,
        () => void setFlaggedSubmit({ ids, flagged: false }).catch(() => {}),
      )
  }

  const moveThreads = (threadIDs: Record<string, string[]>) => {
    const selectedThreads = Object.values(threadIDs).flat()
    if (!selectedThreads.length) return

    if (Object.keys(threadIDs).length === 1 && Object.keys(threadIDs)[0] === store.mailboxIds.junk)
      return handleSetSpamStatus({
        1: selectedThreads,
      })
    const originOf = (tid: string): string | undefined =>
      rows.value?.find((t: Thread) => t.thread_id === tid)?.mailboxes[0]?.mailbox_id
    const originalState: Record<string, string[]> = {}
    for (const tid of selectedThreads) {
      const key = originOf(tid)
      if (key) (originalState[key] ??= []).push(tid)
    }
    if (JSON.stringify(originalState) === JSON.stringify(threadIDs)) return
    closeComposeWindowHolding(selectedThreads)
    const movesAll = (t: string) => [store.mailboxIds.junk, store.mailboxIds.trash].includes(t)

    const snapshot = threadMails(selectedThreads).map((m) => ({
      id: m.id,
      mailbox_ids: m.mailboxes.map((mb) => mb.mailbox_id),
      junk: m.junk,
    }))
    const keptInList =
      (mailbox.value === store.mailboxIds.sent || mailbox.value === 'starred') &&
      Object.keys(threadIDs).every((t) => !movesAll(t))
    const reconcileView = !keptInList && mailbox.value === 'search'
    const forward = Object.entries(threadIDs).map(([target, tids]) => {
      const input = {
        ids: threadMails(tids).map((m) => m.id),
        action: 'move' as const,
        mailbox: target,
        leaves: keptInList || reconcileView ? null : mailbox.value,
        shows: keptInList ? expectedFolders('move', tids, target) : null,
      }
      return () => fileMailsSubmit(input)
    })

    let removedThreads: Thread[] = []
    if (!keptInList && !reconcileView)
      removedThreads = handleSuccessAndRemoveFromList(threadIDs, false)
    const moveToMailboxName = mailboxes.data?.find((m) => m.id === Object.keys(threadIDs)[0])?._name
    const movedBack =
      selectedThreads.length === 1 ? __('Conversation moved back') : __('Conversations moved back')
    const success =
      selectedThreads.length === 1
        ? __('Conversation moved to {0}', [moveToMailboxName])
        : __('Conversations moved to {0}', [moveToMailboxName])

    setUndoAction(undefined)
    if (!keptInList && !reconcileView) {
      let undone = false
      const forwardPromise = (async () => {
        try {
          for (const op of forward) await op()
          mailboxes.refetch().catch(() => {})
          refillIfEmpty()
        } catch (error) {
          if (!undone) restoreThreadsToList(removedThreads)
          setMailsMailboxesSubmit({
            mails: snapshot,
          }).catch(() => {})
          setUndoAction(undefined)
          throw error
        }
      })()
      setUndoAction(
        undoOnClick(
          forwardPromise,
          (inverted) => {
            undone = true
            restoreThreadsToList(removedThreads, inverted)
            setUndoAction(undefined)
            raiseOptimisticToast(inverted, { onClick: movedBack })
          },
          () =>
            setMailsMailboxesSubmit({
              mails: snapshot,
            })
              .then(() => mailboxes.refetch().catch(() => {}))
              .catch((error) => {
                removeThreadsFromList(removedThreads.map((t) => t.thread_id))
                throw error
              }),
        ),
      )
      raiseOptimisticToast(forwardPromise, { onClick: success }, undo)
      return forwardPromise.then(
        () => true,
        () => false,
      )
    }
    if (keptInList) {
      const forwardPromise = (async () => {
        try {
          for (const op of forward) await op()
          mailboxes.refetch().catch(() => {})
        } catch (error) {
          setMailsMailboxesSubmit({
            mails: snapshot,
          }).catch(() => {})
          setUndoAction(undefined)
          throw error
        }
      })()
      setUndoAction(
        afterLanding(forwardPromise, () => {
          setUndoAction(undefined)
          const restore = setMailsMailboxesSubmit({
            mails: snapshot,
          }).then(() => mailboxes.refetch().catch(() => {}))
          raiseOptimisticToast(restore, { onAnswer: movedBack })
        }),
      )
      raiseOptimisticToast(forwardPromise, { onClick: success }, undo)
      return forwardPromise.then(
        () => true,
        () => false,
      )
    }

    const action = async () => {
      try {
        for (const op of forward) await op()
      } catch (error) {
        await setMailsMailboxesSubmit({
          mails: snapshot,
        }).catch(() => {})
        throw error
      }
      handleSuccessAndRemoveFromList(threadIDs)
      setUndoAction(() => {
        const undoAction = async () => {
          await setMailsMailboxesSubmit({
            mails: snapshot,
          })
          resetThreads()
          mailboxes.refetch().catch(() => {})
        }
        raisePromiseToast(undoAction, __('Undoing…'), movedBack)
      })
      mailboxes.refetch().catch(() => {})
    }
    const loading = __('Moving to {0}…', [moveToMailboxName])
    return raisePromiseToast(async () => (await action(), true), loading, success, undo).then(
      (done) => !!done,
    )
  }
  const expectedFolders = (
    action: 'archive' | 'unarchive' | 'move',
    threadIds: string[],
    target?: string,
  ) => {
    const entry = (id: string) => mailboxEntry(id)
    const shows: Record<string, Mailbox[]> = {}
    rows.value
      ?.filter((t: Thread) => threadIds.includes(t.thread_id))
      .forEach((t: Thread) => {
        const messageOf = (item: Thread | Mail) =>
          item === t ? ((t.messages ?? []).find((m) => m.id === t.id) ?? t) : item
        ;[t, ...(t.messages ?? [])].forEach((item) => {
          if (messageOf(item).draft) return
          const ids = item.mailboxes.map((m) => m.mailbox_id)
          const own = ids.includes(store.mailboxIds.sent)
          let next: string[] | undefined
          if (action === 'move' && target)
            next = own
              ? target === store.mailboxIds.inbox
                ? [store.mailboxIds.sent]
                : [store.mailboxIds.sent, target]
              : [target]
          else if (action === 'unarchive' && ids.includes(store.mailboxIds.archive))
            next = [
              ...ids.filter(
                (id) => id !== store.mailboxIds.archive && id !== store.mailboxIds.inbox,
              ),
              ...(own ? [] : [store.mailboxIds.inbox]),
            ]
          else if (own) {
            if (action !== 'archive' || !ids.includes(store.mailboxIds.inbox)) return
            next = ids.filter((id) => id !== store.mailboxIds.inbox)
          } else if (action === 'archive')
            next = [
              ...ids.filter(
                (id) =>
                  ![
                    store.mailboxIds.inbox,
                    store.mailboxIds.junk,
                    store.mailboxIds.trash,
                    store.mailboxIds.archive,
                  ].includes(id),
              ),
              store.mailboxIds.archive,
            ]
          if (!next) return
          const entries = next.map(entry).filter((m): m is Mailbox => !!m)
          if (entries.length === next.length) shows[item.id] = entries
        })
      })
    return shows
  }

  const fileInPlace = (
    action: 'archive' | 'unarchive' | 'snooze' | 'wake',
    threadIds: string[],
    leaves: boolean,
    told: ToastTiming<{ left_inbox: boolean }>,
    until?: string,
  ) => {
    if (!threadIds.length) return
    const mails = threadMails(threadIds)
    const snapshot = mails.map((m) => ({
      id: m.id,
      mailbox_ids: m.mailboxes.map((mb) => mb.mailbox_id),
      junk: m.junk,
    }))
    setUndoAction(undefined)
    const removed = leaves ? handleSuccessAndRemoveFromList(threadIds, false) : []
    let waited: Waited[] = []
    const account = store.accountId
    const ids = mails.map((m) => m.id)
    const leaving = leaves ? mailbox.value : null
    let undone = false
    const forward = (
      action === 'snooze'
        ? afterUndoing(() => snoozeMails.run({ account, ids, until: until!, leaves: leaving }))
        : action === 'wake'
          ? afterUndoing(() => unsnoozeMails.run({ account, ids, leaves: leaving })).then(
              (answer) => {
                waited = answer.waited
                return answer
              },
            )
          : fileMailsSubmit({
              ids,
              action,
              leaves: leaving,
              shows:
                leaves || mailbox.value === 'search' ? null : expectedFolders(action, threadIds),
            })
    ).then(
      (filed) => {
        mailboxes.refetch().catch(() => {})
        if (leaves) refillIfEmpty()
        else if (mailbox.value === 'search') resetThreads()
        if (!leaves) syncAfterAction()
        return filed
      },
      (error) => {
        void setMailsMailboxesSubmit({ mails: snapshot }).catch(() => {})
        if (!undone) restoreThreadsToList(removed)
        setUndoAction(undefined)
        throw error
      },
    )
    setUndoAction(
      undoOnClick(
        forward,
        (inverted) => {
          undone = true
          restoreThreadsToList(removed, inverted)
          setUndoAction(undefined)
          const movedBack =
            threadIds.length > 1 ? __('Conversations moved back') : __('Conversation moved back')
          raiseOptimisticToast(inverted, leaves ? { onClick: movedBack } : { onAnswer: movedBack })
        },
        () =>
          (action === 'wake'
            ? resnooze(account, waited)
            : setMailsMailboxesSubmit({ mails: snapshot })
          ).then(() => {
            mailboxes.refetch().catch(() => {})
            if (mailbox.value === 'search') resetThreads()
          }),
      ),
    )
    raiseOptimisticToast(forward, told, undo)
    return forward.then(
      () => true,
      () => false,
    )
  }

  const archiveThreads = (threadIds: string[]) => {
    const leaves = [store.mailboxIds.inbox, store.mailboxIds.junk, store.mailboxIds.trash].includes(
      mailbox.value,
    )
    const archived =
      threadIds.length > 1 ? __('Conversations archived') : __('Conversation archived')
    return fileInPlace(
      'archive',
      threadIds,
      leaves,
      leaves
        ? { onClick: archived }
        : { onAnswer: (filed) => (filed.left_inbox ? archived : __('Added to Archive')) },
    )
  }

  const unarchiveThreads = (threadIds: string[]) =>
    fileInPlace('unarchive', threadIds, mailbox.value === store.mailboxIds.archive, {
      onClick:
        threadIds.length > 1 ? __('Conversations unarchived') : __('Conversation unarchived'),
    })

  const snoozeThreads = (threadIds: string[], until: string) =>
    fileInPlace(
      'snooze',
      threadIds,
      [store.mailboxIds.inbox, store.mailboxIds.archive].includes(mailbox.value),
      { onClick: snoozedMessage(threadIds.length, until) },
      until,
    )

  const unsnoozeThreads = (threadIds: string[]) =>
    fileInPlace('wake', threadIds, mailbox.value === store.mailboxIds.snoozed, {
      onClick: threadIds.length > 1 ? __('Conversations unsnoozed') : __('Conversation unsnoozed'),
    })

  const setSpamStatus = (threadIDs: SetSeenParams) => {
    const selectedThreads = Object.values(threadIDs).flat()
    const originalState = getOriginalState(selectedThreads, 'junk')
    if (JSON.stringify(originalState) === JSON.stringify(threadIDs)) return
    closeComposeWindowHolding(selectedThreads)
    const spam = Object.keys(threadIDs)[0] === '1'
    const mails = threadMails(selectedThreads)
    const snapshot = mails.map((m) => ({
      id: m.id,
      mailbox_ids: m.mailboxes.map((mb) => mb.mailbox_id),
      junk: m.junk,
    }))
    const ids = snapshot.map((m) => m.id)

    const screenForward = spam ? null : 'Accepted'

    const reconcileView =
      mailbox.value === 'search' ||
      mailbox.value === store.mailboxIds.sent ||
      mailbox.value === 'starred'
    const forward = () =>
      fileMailsSubmit({
        ids,
        action: spam ? 'junk' : 'not_junk',
        screen_action: screenForward,
        leaves: reconcileView ? null : mailbox.value,
      })

    let removedThreads: Thread[] = []
    if (!reconcileView) removedThreads = handleSuccessAndRemoveFromList(threadIDs, false)
    const restore = {
      mails: snapshot,
      screen_action: screenForward ? (spam ? 'Accepted' : 'Spam') : null,
    }
    const restored =
      selectedThreads.length === 1
        ? __('Conversation marked as {0}', [spam ? __('Not Junk') : __('Junk')])
        : __('Conversations marked as {0}', [spam ? __('Not Junk') : __('Junk')])
    const success =
      selectedThreads.length === 1
        ? __('Conversation marked as {0}', [spam ? __('Junk') : __('Not Junk')])
        : __('Conversations marked as {0}', [spam ? __('Junk') : __('Not Junk')])

    setUndoAction(undefined)
    if (!reconcileView) {
      let undone = false
      const forwardPromise = (async () => {
        try {
          await forward()
          mailboxes.refetch().catch(() => {})
          refillIfEmpty()
        } catch (error) {
          if (!undone) restoreThreadsToList(removedThreads)
          setUndoAction(undefined)
          throw error
        }
      })()
      setUndoAction(
        undoOnClick(
          forwardPromise,
          (inverted) => {
            undone = true
            restoreThreadsToList(removedThreads, inverted)
            setUndoAction(undefined)
            raiseOptimisticToast(inverted, { onClick: restored })
          },
          () =>
            setMailsMailboxesSubmit(restore)
              .then(() => mailboxes.refetch().catch(() => {}))
              .catch((error) => {
                removeThreadsFromList(removedThreads.map((t) => t.thread_id))
                throw error
              }),
        ),
      )
      return raiseOptimisticToast(forwardPromise, { onClick: success }, undo)
    }

    const action = async () => {
      await forward()
      let unjunkPane = () => {}
      if (mailbox.value === store.mailboxIds.sent || mailbox.value === 'starred') {
        resetThreads()
        if (spam && threadID.value && selectedThreads.includes(threadID.value)) {
          const rollbacks = threadMails([threadID.value])
            .filter((m) => isReceived(m, store.mailboxIds.sent))
            .map((m) => mailThreadRef.value?.removeMailFromView(m.id).rollback)
          unjunkPane = () => [...rollbacks].reverse().forEach((rollback) => rollback?.())
        }
      } else handleSuccessAndRemoveFromList(threadIDs)
      setUndoAction(() => {
        const undoAction = async () => {
          unjunkPane()
          await setMailsMailboxesSubmit(restore)
          resetThreads()
          mailboxes.refetch().catch(() => {})
        }
        raisePromiseToast(undoAction, __('Undoing…'), restored)
      })
      mailboxes.refetch().catch(() => {})
    }
    const loading = spam ? __('Marking as Junk…') : __('Marking as Not Junk…')
    raisePromiseToast(action, loading, success, undo)
  }
  const handleDeleteThreads = (thread_ids: string[]) => {
    if (!thread_ids?.length) return
    closeComposeWindowHolding(thread_ids)

    const names = currentMailboxMails(thread_ids).map((m) => m.name)
    const removed = handleSuccessAndRemoveFromList(thread_ids, false)
    const forward = bulkDeleteSubmit({
      names,
    })
      .then(() => refillIfEmpty())
      .catch((error) => {
        if (removed.length) restoreThreadsToList(removed)
        throw error
      })
    raiseOptimisticToast(forward, {
      onClick: thread_ids.length === 1 ? __('Conversation deleted') : __('Conversations deleted'),
    })
  }

  const discardDrafts = (thread_ids: string[]) => {
    if (!thread_ids?.length) return
    closeComposeWindowHolding(thread_ids)
    const names = currentMailboxMails(thread_ids).map((m) => m.name)
    const removed = handleSuccessAndRemoveFromList(thread_ids, false)
    const held = removed.flatMap((thread) =>
      thread.messages.filter((m) => m.draft).map((m) => m.id),
    )
    held.forEach(holdDraft)
    const restore = () => {
      held.forEach(releaseDraft)
      if (removed.length) restoreThreadsToList(removed)
    }
    commitAfterUndo({
      message: thread_ids.length === 1 ? __('Draft discarded') : __('Drafts discarded'),
      removal: { kind: 'messages', names },
      onSent: refillIfEmpty,
      restore,
      undoSlot: { set: (action) => setUndoAction(action), retire: retireUndoAction },
    })
  }

  const { runMailRemoval } = useMailRemoval({
    row: (mail) => rows.value?.find((t: Thread) => t.thread_id === mail.thread_id),
    mailThreadRef,
    onEmptied: (mail) => goToNextThreadOrMailbox([mail.thread_id]),
    removeRow: (mail) => {
      const removed = removeThreadsFromList([mail.thread_id])
      return () => {
        if (removed.length) restoreThreadsToList(removed)
      }
    },
    viewMailbox: () => mailbox.value,
    outgoing: () => [store.mailboxIds.sent, store.mailboxIds.drafts].includes(mailbox.value),
    afterForward: refillIfEmpty,
  })

  const mailSnapshot = (mail: Mail) =>
    mailCopies(mail).map((copy) => ({
      id: copy.id,
      mailbox_ids: copy.mailboxes.map((mb) => mb.mailbox_id),
      junk: copy.junk,
    }))
  const handleMailMove = (mail: Mail, target: string) => {
    const snapshot = mailSnapshot(mail)
    const mailboxName = mailboxes.data?.find((m) => m.id === target)?._name
    runMailRemoval(
      mail,
      () =>
        fileMailsSubmit({
          ids: mailCopyIds(mail),
          action: 'move',
          mailbox: target,
        }),
      __('Mail moved to {0}', [mailboxName]),
      {
        undoReq: () =>
          setMailsMailboxesSubmit({
            mails: snapshot,
          }),
        undoSuccess: __('Mail moved back'),
      },
    )
  }
  const handleMailSpam = (mail: Mail, spam: boolean) => {
    const snapshot = mailSnapshot(mail)
    const screenForward = spam ? null : 'Accepted'
    const success = spam ? __('Mail marked as Junk') : __('Mail marked as Not Junk')
    runMailRemoval(
      mail,
      () =>
        fileMailsSubmit({
          ids: mailCopyIds(mail),
          action: spam ? 'junk' : 'not_junk',
          screen_action: screenForward,
        }),
      success,
      {
        undoReq: () =>
          setMailsMailboxesSubmit({
            mails: snapshot,
            screen_action: screenForward ? (spam ? 'Accepted' : 'Spam') : null,
          }),
        undoSuccess: __('Mail marked as {0}', [spam ? __('Not Junk') : __('Junk')]),
      },
    )
  }
  const handleMailDelete = (mail: Mail) =>
    runMailRemoval(
      mail,
      () =>
        bulkDeleteSubmit({
          names: mailCopyNames(mail),
        }),
      __('Mail deleted'),
    )
  const getOriginalState = (
    selectedThreads: string[],
    propertyName: 'seen' | 'junk' | 'flagged',
  ): SetSeenParams => {
    const statusMap: Record<string, 0 | 1> = Object.fromEntries(
      rows.value.map((thread: Thread) => [thread.thread_id, thread[propertyName]]),
    )
    const originalState: SetSeenParams = selectedThreads.reduce(
      (acc: SetSeenParams, thread_id: string) => {
        const key = statusMap[thread_id]
        if (!acc[key]) acc[key] = []
        acc[key].push(thread_id)
        return acc
      },
      {},
    )
    return originalState
  }
  const touchedRows = (threadIds: string[]) =>
    rows.value.filter((t: Thread) => threadIds.includes(t.thread_id))

  const landedOf = (result: unknown) => (result instanceof Promise ? result : undefined)

  const handleMoveThreads = (threadIDs: Record<string, string[]>) => {
    const touched = touchedRows(Object.values(threadIDs).flat())
    const result = moveThreads(threadIDs)
    if (!(store.mailboxIds.junk in threadIDs)) screener.acceptOnAction(touched, landedOf(result))
    return result
  }

  const handleArchiveThreads = (threadIds: string[]) => {
    const touched = touchedRows(threadIds)
    const result = archiveThreads(threadIds)
    screener.acceptOnAction(touched, landedOf(result))
    return result
  }

  const handleUnarchiveThreads = (threadIds: string[]) => {
    const touched = touchedRows(threadIds)
    const result = unarchiveThreads(threadIds)
    screener.acceptOnAction(touched, landedOf(result))
    return result
  }

  const handleAddThreadsToMailbox = (mailboxId: string, threadIds: string[], isUndo = false) => {
    const touched = touchedRows(threadIds)
    const result = addThreadsToMailbox(mailboxId, threadIds, isUndo)
    if (!isUndo) screener.acceptOnAction(touched, landedOf(result))
    return result
  }

  const handleSetSpamStatus = (threadIDs: SetSeenParams) => {
    const junked = threadIDs[1]
    if (Object.keys(threadIDs).length !== 1 || !junked?.length) return setSpamStatus(threadIDs)
    const senders = screener.sendersOf(touchedRows(junked))
    if (!senders.length) return setSpamStatus(threadIDs)
    const mails = threadMails(junked).map((m) => ({
      id: m.id,
      mailbox_ids: m.mailboxes.map((mb) => mb.mailbox_id),
      junk: m.junk,
    }))
    closeComposeWindowHolding(junked)
    const removed = handleSuccessAndRemoveFromList(junked, false)
    void screener.deny(senders, { mails }).then((done) => done || restoreThreadsToList(removed))
  }

  return {
    snoozeThreads,
    unsnoozeThreads,
    handleSetSeen,
    handleSyncUnseen,
    setFlaggedByThreadIDs,
    handleMoveThreads,
    handleArchiveThreads,
    handleUnarchiveThreads,
    handleSetSpamStatus,
    handleAddThreadsToMailbox,
    handleRemoveThreadsFromMailbox,
    junkOrDeleteThreads,
    handleMailMove,
    handleMailSpam,
    handleMailDelete,
    setFlaggedSubmit,
    selectedRows,
    moveToOptions,
    folderOptions,
    showMoveTo,
    showFolders,
    showJunkOrDeleteThreads,
    junkOrDeleteThreadsOptions,
  }
}
