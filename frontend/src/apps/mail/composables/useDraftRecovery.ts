import { until } from '@vueuse/core'
import { toast } from 'frappe-ui'
import { nextTick, readonly, ref, shallowReactive } from 'vue'
import { useRouter } from 'vue-router'

import { api, client } from '@/api'
import { createDraftSaver, type WriteOptions } from '@/apps/mail/composables/draftSaver'
import type { ComposeMailData } from '@/apps/mail/types'
import { useComposeMail } from '@/apps/mail/utils/composables'
import {
  claimDraftCopy,
  draftCopiesOf,
  heldDraftCopyKeys,
  holdDraftCopy,
  isDraftCopyHeldElsewhere,
  listDraftCopies,
  pickDraftCopyMail,
  removeDraftCopy,
  writeDraftCopy,
  type DraftCopy,
  type DraftCopyMail,
} from '@/apps/mail/utils/draftCopies'
import { embeddedImagesIn } from '@/apps/mail/utils/embeddedImages'
import { processInlineImages } from '@/apps/mail/utils/inlineImages'

const claims = new Map<string, () => void>()

type SavedDraft = Pick<DraftCopy, 'key' | 'account' | 'ids' | 'mail' | 'lastSavedAt'>
const savedHere = new Map<string, SavedDraft>()

const stillSaving = new Map<string, () => void>()
export const leaveSavingDraft = (key: string, stop: () => void) => void stillSaving.set(key, stop)
export const takeOverDraft = (key: string) => {
  const stop = stillSaving.get(key)
  stillSaving.delete(key)
  stop?.()
}

const openDrafts = shallowReactive(new Set<() => string>())
export const noteDraftOpen = (key: () => string) => {
  openDrafts.add(key)
  return () => void openDrafts.delete(key)
}
export const isDraftOpen = (key: string) => [...openDrafts].some((open) => open() === key)

export const useReopenDraft = () => {
  const router = useRouter()
  const { composeRequest, requestCompose } = useComposeMail()
  return async (draft: ComposeMailData) => {
    requestCompose({ ...draft, restored: true })
    await nextTick()
    if (composeRequest.value) void router.push('/mail')
  }
}

export const createDraftCopy = (place: () => { user?: string; account: string; key: string }) => {
  const isKept = ref(false)
  let words = ''
  let writtenAt = 0
  let release: (() => void) | undefined
  const letGo = () => {
    release?.()
    release = undefined
    const { key } = place()
    claims.get(key)?.()
    claims.delete(key)
  }
  return {
    isKept: readonly(isKept),
    keep({
      mail,
      ids,
      uploading,
      lastSavedAt,
    }: {
      mail: DraftCopyMail
      ids: string[]
      uploading: string[]
      lastSavedAt?: string
    }) {
      const { user, account, key } = place()
      if (!user) return
      const kept = pickDraftCopyMail(mail)
      const current = JSON.stringify(kept)
      if (current !== words) writtenAt = Date.now()
      words = current
      isKept.value = writeDraftCopy({
        key,
        user,
        account,
        ids,
        savedAt: writtenAt,
        uploading,
        lastSavedAt,
        mail: kept,
      })
      if (isKept.value) release ??= holdDraftCopy(key)
    },
    noteSaved({ mail, ids }: { mail: DraftCopyMail; ids: string[] }) {
      const { account, key } = place()
      if (ids.length) savedHere.set(key, { key, account, ids, mail: pickDraftCopyMail(mail) })
    },
    drop() {
      const { user, account, key } = place()
      savedHere.delete(key)
      if (user) removeDraftCopy(user, account, key)
      isKept.value = false
      letGo()
    },
    release: letGo,
  }
}

const listUnclaimedCopies = async (user: string) => {
  const copies = listDraftCopies(user)
  if (!copies.length) return []
  const held = await heldDraftCopyKeys()
  return copies.filter((copy) => !held.has(copy.key))
}

export const discardDraftCopy = (copy: DraftCopy) =>
  removeDraftCopy(copy.user, copy.account, copy.key)

export const setAsideDraftCopies = (account: string, ids: string[]) => {
  const copies = draftCopiesOf(account, ids)
  copies.forEach((copy) => takeOverDraft(copy.key))
  return () => copies.forEach(discardDraftCopy)
}

export const draftFromCopy = (copy: SavedDraft): ComposeMailData => ({
  ...copy.mail,
  id: copy.ids[0],
  draft_key: copy.key,
  account: copy.account,
  saved_at: copy.lastSavedAt,
  composed: true,
  restored: true,
})

export const takeDraftCopy = (
  {
    user,
    account,
    ...wanted
  }: { user: string; account: string } & ({ id: string } | { key: string } | { newest: true }),
  { opens = true } = {},
) => {
  const copy = listDraftCopies(user).find(
    (kept) =>
      kept.account === account &&
      ('key' in wanted
        ? kept.key === wanted.key
        : ('newest' in wanted || kept.ids.includes(wanted.id)) &&
          !isDraftCopyHeldElsewhere(kept.key)),
  )
  if (!copy) return undefined
  if (opens && !claims.has(copy.key)) {
    claims.set(copy.key, () => {})
    sayWhatIsMissing(copy)
  }
  return draftFromCopy(copy)
}

export const savedSince = (account: string, id: string): ComposeMailData | undefined => {
  const saved = [...savedHere.values()].find(
    (draft) => draft.account === account && draft.ids.indexOf(id) > 0,
  )
  return saved && { ...draftFromCopy(saved), restored: false }
}

const subjectOf = (copy: DraftCopy) => copy.mail.subject?.trim() || __('No subject')

const sayWhatIsMissing = (copy: DraftCopy) => {
  if (!copy.uploading.length) return
  toast.warning(__('Files missing from draft: {0}', [subjectOf(copy)]), {
    description: __('Attach again: {0}', [copy.uploading.join(', ')]),
    duration: Infinity,
  })
}

const claimIfThere = async (copy: DraftCopy) => {
  const release = await claimDraftCopy(copy.key)
  if (release && listDraftCopies(copy.user).some(({ key }) => key === copy.key)) return release
  release?.()
  return undefined
}

export const saySentWithoutChanges = () =>
  toast.warning(__('Message sent without your last changes'), {
    description: __('They are saved as a new draft.'),
    duration: Infinity,
  })

const writeCopy = async (
  { mail, ids, account, key }: Pick<DraftCopy, 'mail' | 'ids' | 'account' | 'key'>,
  options: WriteOptions,
): Promise<void> => {
  const input = {
    account,
    from_email: mail.from_email ?? '',
    to: mail.to ?? [],
    cc: mail.cc ?? [],
    bcc: mail.bcc ?? [],
    subject: mail.subject ?? '',
    ...processInlineImages(mail),
    draft_key: key,
  }
  const silently = { ...options, silent: true }
  const { id, status, error, sent_other_words } = ids.length
    ? await client.mutation(
        api.mail.messages.updateDraft,
        { ...input, id: ids[0], submit: false },
        silently,
      )
    : await client.mutation(
        api.mail.messages.create,
        {
          ...input,
          in_reply_to: mail.in_reply_to,
          in_reply_to_id: mail.in_reply_to_id,
          forwarded_from_id: mail.forwarded_from_id,
          save_as_draft: true,
        },
        silently,
      )
  if (error || (status !== 'Drafted' && status !== 'Submitted'))
    throw new Error(error || __('The server could not process this message.'))
  if (sent_other_words) {
    await writeCopy({ mail, account, ids: [], key: `${key.slice(0, 48)}-after-send` }, options)
    saySentWithoutChanges()
    return
  }
  if (id) savedHere.set(key, { key, account, mail, ids: [id, ...ids.filter((old) => old !== id)] })
}

const saveCopy = (
  copy: DraftCopy,
  { release, onSaved }: { release: () => void; onSaved: () => void },
) => {
  if (embeddedImagesIn(`${copy.mail.html_body}${copy.mail.quoted_content}`).length) {
    return release()
  }
  const saver = createDraftSaver({
    read: () => copy.key,
    canSave: () => true,
    write: (options) => writeCopy(copy, options),
    keepCopy: () => {
      if (saver.status.value === 'gone') saver.stop()
    },
    dropCopy: () => {
      saver.stop()
      discardDraftCopy(copy)
      sayWhatIsMissing(copy)
      onSaved()
    },
    isCopyKept: () => true,
    onRefused: () => saver.stop(),
    onStopped: release,
  })
  leaveSavingDraft(copy.key, saver.stop)
  void saver.saveNow()
}

const THREAD_WAIT_MS = 10_000
const areThreadDraftsShown = ref(false)
export const noteThreadDraftsShown = () => (areThreadDraftsShown.value = true)

export const recoverDraftCopies = async ({
  user,
  accounts,
  isThreadOpen = false,
  openMinimised,
  onSaved,
}: {
  user: string
  accounts: string[]
  isThreadOpen?: boolean
  openMinimised: (draft: ComposeMailData) => boolean
  onSaved: () => void
}) => {
  if (isThreadOpen) await until(areThreadDraftsShown).toBe(true, { timeout: THREAD_WAIT_MS })
  const fresh = (await listUnclaimedCopies(user)).filter(
    (copy) => accounts.includes(copy.account) && !claims.has(copy.key),
  )
  for (const [index, copy] of fresh.entries()) {
    const release = await claimIfThere(copy)
    if (!release) continue
    if (index === 0 && openMinimised(draftFromCopy(copy))) {
      claims.set(copy.key, release)
      sayWhatIsMissing(copy)
    } else saveCopy(copy, { release, onSaved })
  }
}
