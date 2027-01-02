import type { Transaction } from '@tiptap/pm/state'
import { toast } from 'frappe-ui'
import { Mention } from 'frappe-ui/editor'
import { computed, inject, nextTick, onScopeDispose, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api, client, type InputOf, type OutputOf } from '@/api'
import { useDriveDialogs } from '@/apps/drive'
import {
  classifySaveError,
  createDraftSaver,
  type SaveFailure,
  type SaveStatus,
  type WriteOptions,
} from '@/apps/mail/composables/draftSaver'
import {
  createDraftCopy,
  leaveSavingDraft,
  noteDraftOpen,
  saySentWithoutChanges,
  takeOverDraft,
  useReopenDraft,
} from '@/apps/mail/composables/useDraftRecovery'
import { getAttachmentUrl } from '@/apps/mail/resources'
import type {
  Attachment,
  ComposeMailData,
  DraftRecipient,
  Identity,
  UserResource,
} from '@/apps/mail/types'
import { commitAfterUndo, downloadUrlAsFile, formatBytes, raiseToast } from '@/apps/mail/utils'
import { injectAccountScope, type AccountScope } from '@/apps/mail/utils/accountScope'
import {
  useComposeMail as useComposeRequest,
  useDiscardingDrafts,
  useListReload,
  useUndo,
} from '@/apps/mail/utils/composables'
import { DRAFT_COPY_FIELDS } from '@/apps/mail/utils/draftCopies'
import { forgetDraftInList, showDraftInList } from '@/apps/mail/utils/draftsInList'
import { createEditorBody } from '@/apps/mail/utils/editorBody'
import { embeddedImagesIn, uploadEmbeddedImages } from '@/apps/mail/utils/embeddedImages'
import { inertHtml } from '@/apps/mail/utils/html'
import { processInlineImages } from '@/apps/mail/utils/inlineImages'
import { createMentionSuggestion, type MentionCandidate } from '@/apps/mail/utils/mentionSuggestion'
import { QuotedContentExtension } from '@/apps/mail/utils/quotedContentExtension'
import {
  moveRecipient as moveRecipientBetweenFields,
  type RecipientField,
} from '@/apps/mail/utils/recipientFields'
import { suppressedExplanation } from '@/apps/mail/utils/submission'
import {
  CustomImageExtension,
  mailEditorKit,
  type uploadFunction,
} from '@/apps/mail/utils/text-editor'
import { undoSendPeriodOf } from '@/apps/mail/utils/undoSend'
import { mailboxParam } from '@/apps/mail/utils/unifiedFolders'
import { randomId } from '@/platform/random-id'
import { translate as __ } from '@/platform/translation'

interface EditorHost {
  editor?: {
    getHTML: () => string
    commands: {
      insertContent: (content: string) => void
      focus: () => void
      setTextSelection: (range: { from: number; to: number }) => void
      command: (fn: (props: { tr: Transaction }) => boolean) => boolean
    }
    state: {
      doc: {
        descendants: (
          fn: (node: { type: { name: string }; attrs: { id?: string } }) => void,
        ) => void
      }
      selection: { from: number; to: number }
    }
  } | null
}
interface ComposeMailOptions {
  scope?: AccountScope
  mailDetails?: ComposeMailData
  isInThread?: boolean
  autosave?: boolean
  reloadMails: () => void
  showSent?: () => Promise<void>
  shownThread?: () => string | undefined
  close: () => void
  isOpen: () => boolean
  onDiscardUnsaved?: () => void
  onDiscardStarted?: () => void
  host: () => EditorHost | null | undefined
  root: () => HTMLElement | null | undefined
  uploadInlineImage: typeof uploadFunction
}

export interface SaveState {
  status: SaveStatus
  failure?: SaveFailure
  isFailing: boolean
  isCopyKept: boolean
  isInDrafts: boolean
  lastSavedAt?: string
}

const movingUploads = new Map<string, { names: string[]; files: Promise<Attachment[]> }>()

class UnsentImageError extends Error {}
class SentWithoutChangesError extends Error {}
class OversizedImageError extends Error {
  constructor(
    readonly size: number,
    readonly limit: number,
  ) {
    super()
  }
}

const OPENS_IN_TAB = new Set([
  'application/pdf',
  'image/avif',
  'image/bmp',
  'image/gif',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'text/plain',
  'audio/aac',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
  'audio/wav',
  'audio/webm',
  'audio/x-wav',
  'video/mp4',
  'video/ogg',
  'video/quicktime',
  'video/webm',
])

export const useComposeMail = (options: ComposeMailOptions) => {
  const { mailDetails, isInThread = false, reloadMails, close, isOpen, host } = options

  const { requestCompose } = useComposeRequest()
  const reopenDraft = useReopenDraft()
  const { requestListReload } = useListReload()
  const { holdDraft, releaseDraft, restoreDraft } = useDiscardingDrafts()
  const router = useRouter()
  const route = useRoute()

  const user = inject<UserResource>('$user')
  if (!user) throw new Error('Mail user resource is not provided')
  const scope = options.scope ?? injectAccountScope()
  const { accountId: scopeAccountId, identities, mailboxIds } = scope
  const getIdentity = (email: string) =>
    identities.value.data?.find((identity: Identity) => identity.email === email)
  const showsFrom = computed(
    () => (user.data.accounts?.length ?? 0) > 1 || (identities.value.data?.length ?? 0) > 1,
  )
  const accountPath = () => `/mail/account/${encodeURIComponent(scopeAccountId.value)}`
  const shownThread = () => options.shownThread?.() ?? route.params.threadID
  const viewSentAction = (threadID: string | null | undefined) => {
    const sentId = mailboxIds.value.sent
    if (!threadID || !sentId || shownThread() === threadID) return undefined
    return {
      label: __('View'),
      onClick: () => {
        const sent = mailboxParam(sentId, scope.mailboxes.value.data)
        return router.push(
          `${accountPath()}/mailbox/${encodeURIComponent(sent)}/${encodeURIComponent(threadID)}`,
        )
      },
    }
  }
  const getDefaultFromEmail = () => {
    const identityEmails = identities.value.data?.map((i: Identity) => i.email) ?? []
    const defaultOutgoingEmail = scope.account.value?.default_outgoing_email
    const identityMatching = (email?: string | null) =>
      identityEmails.find((e) => e.toLowerCase() === email?.toLowerCase())
    return (
      identityMatching(mailDetails?.from_email) ??
      identityMatching(defaultOutgoingEmail) ??
      identityEmails[0] ??
      user.data.email
    )
  }
  const mail = reactive({
    name: mailDetails?.name || '',
    id: mailDetails?.id || '',
    from_email: getDefaultFromEmail(),
    to: mailDetails?.to || [],
    cc: mailDetails?.cc || [],
    bcc: mailDetails?.bcc || [],
    attachments: mailDetails?.attachments || [],
    subject: mailDetails?.subject || '',
    html_body: mailDetails?.html_body || '',
    quoted_content: mailDetails?.quoted_content || '',
    in_reply_to: mailDetails?.in_reply_to || '',
    in_reply_to_id: mailDetails?.in_reply_to_id || '',
    forwarded_from_id: mailDetails?.forwarded_from_id || '',
    composed: true,
    restored: false,
    draft_key: mailDetails?.draft_key || randomId(),
  })
  const writing = () => JSON.stringify(DRAFT_COPY_FIELDS.map((field) => mail[field]))

  const isRecipientsEmpty = computed(() => [mail.to, mail.cc, mail.bcc].every((d) => !d.length))

  const uploads = ref<string[]>([])
  const inUpload = new Set<Promise<unknown>>()
  const isUploading = computed(() => uploads.value.length > 0)
  const trackUpload = <T>(name: string, upload: Promise<T>): Promise<T> => {
    uploads.value = [...uploads.value, name]
    const done = upload.finally(() => {
      const index = uploads.value.indexOf(name)
      uploads.value = uploads.value.filter((_, at) => at !== index)
      inUpload.delete(done)
    })
    inUpload.add(done)
    return done
  }
  const uploadInlineImage: typeof uploadFunction = (file) =>
    trackUpload(file.name, options.uploadInlineImage(file))

  const moveRecipient = (recipient: DraftRecipient, from: RecipientField, to: RecipientField) =>
    moveRecipientBetweenFields(mail, recipient.email, from, to)
  const isBodyEmpty = computed(() => {
    if (!mail.html_body) return true
    const element = inertHtml(mail.html_body)
    return !element.textContent?.trim() && element.querySelector('img, video, svg') === null
  })
  const isMailEmpty = computed(
    () =>
      !mail.subject &&
      !mail.quoted_content &&
      !mail.attachments?.length &&
      isRecipientsEmpty.value &&
      isBodyEmpty.value,
  )
  const fieldsOf = () =>
    JSON.stringify([
      mail.to,
      mail.cc,
      mail.bcc,
      mail.subject,
      mail.attachments,
      mail.quoted_content,
    ])
  const openedWith = fieldsOf()
  const isUntouched = computed(
    () =>
      !isSavedDraft &&
      !isUploading.value &&
      fieldsOf() === openedWith &&
      bodyText(mail.html_body) === bodyText(buildSignature(mail.from_email) + prefilledBody) &&
      imageCount(mail.html_body) === imageCount(buildSignature(mail.from_email) + prefilledBody),
  )
  const openQuotedContent = () => {
    const editor = host()?.editor
    const caret = editor?.state.selection
    mail.html_body += `<div><br></div>${mail.quoted_content}`
    mail.quoted_content = ''
    if (editor && caret)
      nextTick(() => editor.commands.setTextSelection({ from: caret.from, to: caret.to }))
  }

  const buildSignature = (email?: string) => {
    const identity = getIdentity(email!)
    return identity?.html_signature
      ? '<div><br></div><div><br></div><div class="frappe_mail_signature">' +
          identity.html_signature +
          '</div>'
      : ''
  }
  const imageCount = (html: string) => (html?.match(/<img\b/gi) ?? []).length
  const bodyText = (html: string) => inertHtml(html || '').textContent?.trim() ?? ''

  const isSavedDraft = !!mailDetails?.id || !!mailDetails?.composed

  const prefilledBody = isSavedDraft ? '' : mailDetails?.html_body || ''

  watch(
    () => identities.value.data,
    (loaded) => {
      if (loaded?.length && !getIdentity(mail.from_email)) mail.from_email = getDefaultFromEmail()
    },
  )

  watch(
    () => buildSignature(mail.from_email),
    (signature, previous) => {
      if (isBodyEmpty.value && isSavedDraft) return
      if (
        isBodyEmpty.value ||
        bodyText(mail.html_body) === bodyText((previous ?? '') + prefilledBody)
      ) {
        mail.html_body = signature + prefilledBody
        void nextTick(() => host()?.editor?.commands.setTextSelection({ from: 0, to: 0 }))
      }
    },
    {
      immediate: true,
    },
  )

  const isDiscarding = ref(false)

  let listOwesReload = false
  let shownInList: { account: string; threadId: string } | undefined
  const forgetShownDraft = () => {
    if (shownInList) forgetDraftInList(shownInList.account, shownInList.threadId)
    shownInList = undefined
  }

  const payListDebt = () => {
    if (!listOwesReload) return
    listOwesReload = false
    reloadMails()
  }
  const formerIds = new Set<string>()
  const isSending = ref(false)
  let heldFocus = false
  const holdKeys = (e: KeyboardEvent) => {
    if (!isSending.value || !heldFocus) return
    const focused = document.activeElement
    if (!focused || focused === document.body) e.stopPropagation()
  }
  window.addEventListener('keydown', holdKeys, true)
  onScopeDispose(() => window.removeEventListener('keydown', holdKeys, true))

  let savedIn = mailDetails?.id ? scopeAccountId.value : ''
  const draftAccount = () => savedIn || scopeAccountId.value

  const localCopy = createDraftCopy(() => ({
    user: user.data?.name,
    account: draftAccount(),
    key: mail.draft_key,
  }))

  let finished = false
  let left = false
  const draftIds = () => [mail.id, ...formerIds].filter((id): id is string => !!id)
  const keepCopy = () =>
    localCopy.keep({
      mail,
      ids: draftIds(),
      uploading: [...uploads.value],
      lastSavedAt: saveState.value.lastSavedAt,
    })
  const saver = createDraftSaver({
    read: writing,
    canSave: () =>
      options.autosave !== false && (!!mail.id || (!isMailEmpty.value && !isUntouched.value)),
    prepare: () => uploadBodyImages(),
    write: (write) =>
      mail.id
        ? updateDraftSubmit({ submit: false }, write)
        : createMailSubmit({ save_as_draft: true }, write),
    keepCopy: () => {
      keepCopy()
      if (left) sayIfStuck()
    },
    dropCopy: () => {
      localCopy.drop()
      localCopy.noteSaved({ mail, ids: draftIds() })
      dismissRefusal()
      settledAfterLeaving()
    },
    isCopyKept: () => localCopy.isKept.value,
    onRefused: (message) => {
      if (!left) refusalToast = toast.error(__('Draft not saved'), { description: message })
    },
    onStopped: () => {
      finished = true
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('visibilitychange', onHidden)
      localCopy.release()
    },
  })
  watch(writing, () => saver.edited())

  const saveState = computed<SaveState>(() => ({
    status: saver.status.value,
    failure: saver.failure.value,
    isFailing: saver.isFailing.value,
    isCopyKept: localCopy.isKept.value,
    isInDrafts: !!mail.id,
    lastSavedAt: saver.lastSavedAt.value ?? mailDetails?.saved_at,
  }))

  const isSafeToClose = () =>
    !isUploading.value &&
    (!saver.hasUnsaved() || (saver.status.value !== 'saving' && localCopy.isKept.value))

  const KEEPALIVE_LIMIT = 60_000
  const leavingOptions = (): WriteOptions =>
    new TextEncoder().encode(writing()).length < KEEPALIVE_LIMIT ? { keepalive: true } : {}

  const onBeforeUnload = (event: BeforeUnloadEvent) => {
    if (isSafeToClose()) return
    void saver.saveNow(leavingOptions())
    event.preventDefault()
  }
  const onHidden = () => {
    if (document.visibilityState !== 'hidden' || !saver.hasUnsaved()) return
    keepCopy()
    if (!saver.failure.value || !localCopy.isKept.value) void saver.saveNow(leavingOptions())
  }
  window.addEventListener('beforeunload', onBeforeUnload)
  document.addEventListener('visibilitychange', onHidden)

  let refusalToast: ReturnType<typeof toast.error> | undefined
  const dismissRefusal = () => {
    if (refusalToast !== undefined) toast.dismiss(refusalToast)
    refusalToast = undefined
  }
  let unsavedToast: ReturnType<typeof toast.error> | undefined
  const dismissUnsavedToast = () => {
    if (unsavedToast === undefined) return false
    toast.dismiss(unsavedToast)
    unsavedToast = undefined
    return true
  }
  function settledAfterLeaving() {
    if (!left || isUploading.value) return
    if (dismissUnsavedToast()) raiseToast(__('Draft saved'))
    saver.stop()
  }

  let sending: Promise<void> | undefined
  const leave = async () => {
    noteClosed?.()
    if (finished) return
    left = true
    await sending?.catch(() => {})
    await Promise.allSettled(inUpload)
    const saved = await saver.saveNow()
    if (finished) return
    if (saved || !saver.hasUnsaved()) saver.stop()
    else keepUnsavedDraft()
  }

  const handOffUploads = () => {
    if (!inUpload.size) return
    const attached = mail.attachments.length
    movingUploads.set(mail.draft_key, {
      names: [...uploads.value],
      files: Promise.allSettled(inUpload).then(() => mail.attachments.slice(attached)),
    })
  }
  const takeOverUploads = () => {
    const moving = movingUploads.get(mail.draft_key)
    if (!moving) return
    movingUploads.delete(mail.draft_key)
    const arrived = moving.files.then((files) => void mail.attachments.push(...files))
    void trackUpload(moving.names.join(', '), arrived)
  }
  const handOff = (): ComposeMailData => {
    noteClosed?.()
    handOffUploads()
    mail.restored = saver.hasUnsaved()
    saver.stop()
    return { ...JSON.parse(JSON.stringify(mail)), saved_at: saveState.value.lastSavedAt }
  }

  let noteClosed: (() => void) | undefined
  onScopeDispose(() => noteClosed?.())
  const onOpened = () => {
    takeOverDraft(mail.draft_key)
    noteClosed = noteDraftOpen(() => mail.draft_key)
    takeOverUploads()
    if (mailDetails?.restored) void saver.saveNow()
    else saver.baseline(!!mailDetails?.id)
  }

  const detachFromGoneDraft = () => {
    localCopy.drop()
    formerIds.clear()
    savedIn = ''
    mail.id = ''
    mail.draft_key = randomId()
  }
  const keepAsNewDraft = () => {
    detachFromGoneDraft()
    void nextTick(() => host()?.editor?.commands.focus())
    return saver.startOver()
  }

  const undoSendWindowMs = (period?: number | null) =>
    (period ?? undoSendPeriodOf(user.data)) * 1000

  const sendMode = ref<'undo' | 'scheduled'>('undo')
  const refuseSend = (message: string, sendAt?: string) => {
    if (sendAt) throw new Error(message)
    raiseToast(message, 'error')
  }
  let sendFailureToast: ReturnType<typeof toast.error> | undefined
  const dismissSendFailure = () => {
    if (sendFailureToast !== undefined) toast.dismiss(sendFailureToast)
    sendFailureToast = undefined
  }
  const sendMail = async (sendAt?: string) => {
    if (isSending.value || finished) return
    dismissSendFailure()
    if (saver.status.value === 'gone')
      return refuseSend(
        __('This draft changed elsewhere. Keep yours as a new draft to send it.'),
        sendAt,
      )
    if (isUploading.value) return refuseSend(__('Wait for attachments to finish uploading'), sendAt)
    if (isRecipientsEmpty.value) return refuseSend(__('Add at least one recipient'), sendAt)
    sending = send(sendAt)
    try {
      await sending
    } catch (error) {
      if (error instanceof SentWithoutChangesError) return
      const { title, reason } = whyNotSent(error)
      if (sendAt) throw new Error(reason)
      if (error instanceof UnsentImageError) raiseToast(error.message, 'error')
      else sendFailureToast = toast.error(title, { description: reason })
    } finally {
      sending = undefined
    }
  }
  const send = async (sendAt?: string) => {
    sendMode.value = sendAt ? 'scheduled' : 'undo'
    heldFocus = !!options.root()?.contains(document.activeElement)
    isSending.value = true
    try {
      const { draft_key } = mail
      await saver.hold()
      if (finished) return
      if (mail.draft_key !== draft_key) throw new SentWithoutChangesError()
      refuseUnsentImages(await uploadBodyImages())
      if (mail.id)
        await updateDraftSubmit({
          submit: true,
          send_at: sendAt,
          undo_send: !sendAt,
        })
      else
        await createMailSubmit({
          save_as_draft: false,
          send_at: sendAt,
          undo_send: !sendAt,
        })
      close()
    } catch (error) {
      if (error instanceof SentWithoutChangesError) void saver.startOver()
      else saver.resume(error)
      throw error
    } finally {
      isSending.value = false
      if (!finished && heldFocus) void nextTick(() => host()?.editor?.commands.focus())
    }
  }
  const whyNotSent = (error: unknown) => {
    const result = classifySaveError(error, navigator.onLine)
    const notSent = (reason: string) => ({ title: __('Message not sent'), reason })
    if (result.kind === 'gone')
      return notSent(__('This draft was sent, edited or discarded elsewhere.'))
    if (result.kind === 'refused') return notSent(result.message)
    if (result.kind === 'offline')
      return notSent(__('You are offline. Send it again when you are back.'))
    if (result.cause === 'connection')
      return {
        title: __('Message may not have been sent'),
        reason: __('The connection dropped. You can safely send it again.'),
      }
    return notSent(
      result.cause === 'server'
        ? __('The server is down. Try again in a moment.')
        : __('Something went wrong. Try again in a moment.'),
    )
  }
  const keepUnsavedDraft = () => {
    leaveSavingDraft(mail.draft_key, () => {
      dismissUnsavedToast()
      saver.stop()
    })
    dismissRefusal()
    sayIfStuck()
  }
  function sayIfStuck() {
    if (localCopy.isKept.value || unsavedToast !== undefined) return
    const { failure, status } = saver
    const refusal = failure.value?.kind === 'refused' && failure.value.message
    const account = draftAccount()
    unsavedToast = toast.error(__('Draft not saved'), {
      description:
        refusal ||
        (status.value === 'gone'
          ? __('It was sent, edited or discarded elsewhere.')
          : __('Your changes are kept here until you reopen the draft')),
      duration: Infinity,
      action: {
        label: __('Reopen'),
        onClick: () => {
          dismissUnsavedToast()
          void reopenDraft({ ...handOff(), account })
        },
      },
    })
  }
  const discardMail = async () => {
    if (finished) return
    isDiscarding.value = true
    await saver.hold()
    if (finished) return
    const account = draftAccount()
    if (saver.status.value === 'gone') detachFromGoneDraft()
    localCopy.drop()
    saver.stop()
    const draft: ComposeMailData = JSON.parse(JSON.stringify(mail))
    const thread = isInThread && draft.id ? router.currentRoute.value.fullPath : undefined
    forgetShownDraft()
    options.onDiscardUnsaved?.()
    options.onDiscardStarted?.()
    close()
    isDiscarding.value = false
    if (isUntouched.value) {
      if (draft.id)
        void client
          .mutation(api.mail.messages.deleteDraft, { account, id: draft.id })
          .then(requestListReload, () => {})
      return
    }
    const heldIds = draft.id ? [draft.id, ...formerIds] : []
    heldIds.forEach(holdDraft)
    commitAfterUndo({
      message: __('Draft discarded'),
      removal: draft.id
        ? { kind: 'draft', account, id: draft.id }
        : { kind: 'messages', names: [] },
      onSent: requestListReload,
      restore: () => {
        if (thread) {
          const copy = { ...draft, account, restored: true }
          heldIds.forEach((id) => restoreDraft(id, copy))
          requestListReload()
          if (router.currentRoute.value.fullPath !== thread) void router.push(thread)
          return
        }
        heldIds.forEach(releaseDraft)
        requestCompose({ ...draft, account, restored: true })
      },
      undoSlot: {
        set: (action) => setUndoAction(action, { outlivesView: true }),
        retire: retireUndoAction,
      },
    })
  }

  const onClosed = () => {
    isDiscarding.value = false
  }

  const showScheduleModal = ref(false)
  const openScheduleModal = () => {
    if (isRecipientsEmpty.value) return raiseToast(__('Add at least one recipient'), 'error')
    showScheduleModal.value = true
  }
  const remindAt = ref<string>()
  const setRemindAt = async (at?: string) => {
    remindAt.value = at
  }

  const scheduleSend = (sendAt: string) => sendMail(sendAt)

  async function undoSendSubmit({ account, id }: { account: string; id: string }) {
    const input: InputOf<typeof api.mail.scheduled.cancel> = {
      account,
      id,
    }
    await client.mutation(api.mail.scheduled.cancel, input)
    reloadMails()
    raiseToast(__('Message unsent. It is back in your drafts.'))
  }
  const { setUndoAction, retireUndoAction } = useUndo()

  const offerUndoSend = (
    account: string,
    submissionId: string,
    windowMs: number,
    threadId?: string,
  ) => {
    const undoSendNow = () => {
      toast.dismiss(sentToast)
      retireUndoAction(undoSendNow)
      void undoSendSubmit({
        account,
        id: submissionId,
      }).catch(() => {})
    }
    setUndoAction(undoSendNow, {
      outlivesView: true,
    })
    setTimeout(() => retireUndoAction(undoSendNow), windowMs)

    const sentToast = raiseToast(
      __('Message sent'),
      'success',
      {
        label: __('Undo'),
        onClick: undoSendNow,
      },
      windowMs,
      viewSentAction(threadId),
    )
  }
  const onMailUpdateSuccess = async (
    result: SendResult,
    { isSend, asked }: { isSend: boolean; asked: string },
  ) => {
    const { id, status, error, thread_id } = result
    if (status === 'Submitted') dismissSendFailure()
    if (status === 'Submitted' && (result.sent_other_words || (!isSend && writing() !== asked)))
      return onSentWithoutChanges(isSend)
    if (id && mail.id && mail.id !== id) formerIds.add(mail.id)
    if (id) mail.id = id
    if (error) throw new Error(error)
    if (status === 'Submitted') return onSubmitted(result)
    if (status !== 'Drafted') throw new Error(__('The server could not process this message.'))
    if (isDiscarding.value || finished) return
    if (!isOpen() && unsavedToast === undefined) raiseToast(__('Draft saved'))
    if (!isInThread) return reloadMails()
    listOwesReload = true
    if (!thread_id || !id) return
    shownInList = { account: draftAccount(), threadId: thread_id }
    showDraftInList(shownInList.account, thread_id, id, mail.html_body)
  }
  const onSentWithoutChanges = async (isSend: boolean) => {
    detachFromGoneDraft()
    saySentWithoutChanges()
    reloadMails()
    if (isSend) throw new SentWithoutChangesError()
    await createMailSubmit({ save_as_draft: true })
  }
  const onSubmitted = async (result: SendResult) => {
    const isLateAnswer = !isSending.value
    const wasSentEarlier = isLateAnswer || result.sent_other_words !== undefined
    if (wasSentEarlier) sendMode.value = result.undo_send_period ? 'undo' : 'scheduled'
    localCopy.drop()
    saver.stop()
    dismissUnsavedToast()
    forgetShownDraft()
    confirmResult(result, wasSentEarlier)
    if (options.showSent) {
      listOwesReload = false
      await options.showSent().catch(reloadMails)
    } else reloadMails()
    if (isLateAnswer) close()
  }
  type SendResult = OutputOf<typeof api.mail.messages.create>
  type RefusedRecipient = SendResult['refused_recipients'][number]
  const confirmResult = (result: SendResult, wasSentEarlier: boolean) => {
    const { refused_recipients: refused = [] } = result
    if (!isSentToNobody(refused)) confirmSent(result, wasSentEarlier)
    for (const recipient of refused)
      toast.error(__('Not sent to {0}', [recipient.email]), {
        description: recipient.suppressed ? suppressedExplanation() : recipient.smtp_reply,
        duration: Infinity,
      })
  }
  const isSentToNobody = (refused: RefusedRecipient[]) => {
    const refusedEmails = new Set(refused.map((recipient) => recipient.email.toLowerCase()))
    return (
      refused.length > 0 &&
      [...mail.to, ...mail.cc, ...mail.bcc].every((recipient) =>
        refusedEmails.has(recipient.email.toLowerCase()),
      )
    )
  }
  const confirmSent = (
    { thread_id, submission_id, send_at, undo_send_period }: SendResult,
    wasSentEarlier: boolean,
  ) => {
    const leftToUndoMs = wasSentEarlier
      ? Math.min(undoSendWindowMs(undo_send_period), Date.parse(send_at ?? '') - Date.now())
      : undoSendWindowMs(undo_send_period)
    if (send_at && submission_id && sendMode.value === 'undo' && leftToUndoMs > 0)
      offerUndoSend(draftAccount(), submission_id, leftToUndoMs, thread_id ?? undefined)
    else if (send_at && sendMode.value === 'scheduled')
      raiseToast(__('Send scheduled'), 'success', {
        label: __('View'),
        onClick: () => router.push(`${accountPath()}/outbox`),
      })
    else raiseToast(__('Message sent'), 'success', viewSentAction(thread_id))
  }

  async function createMailSubmit(
    {
      save_as_draft,
      send_at,
      undo_send,
    }: {
      save_as_draft: boolean
      send_at?: string
      undo_send?: boolean
    },
    write: WriteOptions = {},
  ) {
    const account = draftAccount()
    const input: InputOf<typeof api.mail.messages.create> = {
      account,
      from_email: mail.from_email,
      to: mail.to,
      cc: mail.cc,
      bcc: mail.bcc,
      subject: mail.subject,
      in_reply_to: mail.in_reply_to,
      in_reply_to_id: mail.in_reply_to_id,
      forwarded_from_id: mail.forwarded_from_id,
      ...processInlineImages(mail, { sending: !save_as_draft }),
      from_name: getIdentity(mail.from_email)?._name ?? '',
      save_as_draft,
      send_at,
      undo_send,
      remind_at: save_as_draft ? undefined : remindAt.value,
      draft_key: mail.draft_key,
    }
    const asked = writing()
    const result = await client.mutation(api.mail.messages.create, input, {
      ...write,
      silent: true,
    })
    savedIn = account
    await onMailUpdateSuccess(result, { isSend: !save_as_draft, asked })
  }
  async function uploadBodyImages() {
    if (isUploading.value) return new Map<string, unknown>()
    const embedded = await uploadEmbeddedImages(
      mail.html_body + mail.quoted_content,
      uploadEmbeddedImage,
    )
    if (embedded.uploaded) {
      const editor = host()?.editor
      if (editor) {
        editor.commands.command(({ tr }) => embedded.inDocument(tr.setMeta('addToHistory', false)))
      } else mail.html_body = embedded.inHtml(mail.html_body)
      mail.quoted_content = embedded.inHtml(mail.quoted_content)
    }
    return embedded.failures
  }
  const refuseUnsentImages = (failures: Map<string, unknown>) => {
    const [unsent] = embeddedImagesIn(mail.html_body + (mail.quoted_content ?? ''))
    if (!unsent) return
    const image = unsent.name
      ? `“${unsent.name}”`
      : __('Image {0} in the message', [unsent.position])
    const failure = failures.get(unsent.url)
    throw new UnsentImageError(
      failure instanceof OversizedImageError
        ? __('{0} is {1}. Mail can attach files up to {2}. Remove it or use a smaller one.', [
            image,
            formatBytes(failure.size),
            formatBytes(failure.limit),
          ])
        : __('{0} did not upload, so the message was not sent. Try again, or remove it.', [image]),
    )
  }
  const uploadEmbeddedImage = async (file: File) => {
    const limit = user.data?.max_attachment_size
    if (limit && file.size > limit) throw new OversizedImageError(file.size, limit)
    return uploadInlineImage(file)
  }
  async function updateDraftSubmit(
    {
      submit,
      send_at,
      undo_send,
    }: {
      submit: boolean
      send_at?: string
      undo_send?: boolean
    },
    write: WriteOptions = {},
  ) {
    const input: InputOf<typeof api.mail.messages.updateDraft> = {
      account: draftAccount(),
      id: mail.id,
      from_email: mail.from_email,
      to: mail.to,
      cc: mail.cc,
      bcc: mail.bcc,
      subject: mail.subject,
      ...processInlineImages(mail, { sending: submit }),
      from_name: getIdentity(mail.from_email)?._name ?? '',
      submit,
      send_at,
      undo_send,
      remind_at: submit ? remindAt.value : undefined,
      draft_key: mail.draft_key,
    }
    const asked = writing()
    const result = await client.mutation(api.mail.messages.updateDraft, input, {
      ...write,
      silent: true,
    })
    await onMailUpdateSuccess(result, { isSend: submit, asked })
  }
  const isLoading = computed(() => saver.isWriting.value || isSending.value)

  const openAttachment = async (blob_id?: string, type?: string, filename?: string) => {
    if (!blob_id) return

    const mime = type?.split(';')[0].trim().toLowerCase() ?? ''
    if (!OPENS_IN_TAB.has(mime)) {
      const url = await getAttachmentUrl(
        blob_id,
        'application/octet-stream',
        scopeAccountId.value,
      ).catch(() => '')
      if (url) downloadUrlAsFile(url, filename || 'attachment')
      return
    }
    const tab = window.open('', '_blank')
    if (!tab) return raiseToast(__('Allow popups to open attachments'), 'error')
    try {
      tab.location.href = await getAttachmentUrl(blob_id, mime, scopeAccountId.value)
    } catch {
      tab.close()
    }
  }

  const attachFile = (
    doc: { file_name?: string; file_url?: string; file_size?: number },
    type?: string,
  ) => {
    const file: Attachment & { file_name: string; file_size: number } = {
      filename: doc.file_name ?? '',
      file_name: doc.file_name ?? '',
      blob_id: '',
      type: type ?? '',
      size: doc.file_size ?? 0,
      file_size: doc.file_size ?? 0,
      file_url: doc.file_url ?? null,
      disposition: 'attachment',
    }
    mail.attachments.push(file)
  }

  const driveDialogs = useDriveDialogs()
  const attachFromDrive = async () => {
    const files = await driveDialogs.pickFiles({
      title: __('Attach from Drive'),
      action: __('Attach'),
    })
    if (!files?.length) return
    try {
      const attached = await trackUpload(
        files.map(({ title }) => title).join(', '),
        client.mutation(api.mail.attachments.fromDrive, {
          nodes: files.map(({ name }) => name),
        }),
      )
      for (const file of attached) attachFile(file)
    } catch {}
  }

  const mentionedRecipients = new Set<string>()
  const addMentionedRecipient = ({ email, display_name, image }: MentionCandidate) => {
    if ([...mail.to, ...mail.cc, ...mail.bcc].some((r) => r.email === email)) return
    mail.to.push({
      email,
      display_name,
      image,
    })
    mentionedRecipients.add(email)
  }
  const dropUnmentionedRecipients = () => {
    const editor = host()?.editor
    if (!editor || !mentionedRecipients.size) return
    const mentioned = new Set<string>()
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'mention' && node.attrs.id) mentioned.add(node.attrs.id)
    })
    for (const email of mentionedRecipients) {
      if (mentioned.has(email)) continue
      mail.to = mail.to.filter((recipient) => recipient.email !== email)
      mentionedRecipients.delete(email)
    }
  }
  const editorExtensions = [
    ...mailEditorKit({
      image: CustomImageExtension.configure({ uploadFunction: uploadInlineImage }),
    }),
    QuotedContentExtension,
    Mention,
    createMentionSuggestion({
      account: () => scopeAccountId.value,
      onSelect: addMentionedRecipient,
    }),
  ]
  const appendEmoji = (emoji: string) => {
    const editor = host()?.editor
    editor?.commands.insertContent(emoji)
    editor?.commands.focus()
  }

  const editorBody = createEditorBody()
  const editorContent = computed(() => editorBody.toEditor(mail.html_body))
  let lastFromEditor = ''
  const onEditorChange = (value: unknown) => {
    if (typeof value !== 'string') return
    lastFromEditor = editorBody.fromEditor(value)
    mail.html_body = lastFromEditor
    dropUnmentionedRecipients()
  }
  watch(
    () => mail.html_body,
    (body) => {
      if (body === lastFromEditor) return
      void nextTick(() => {
        const editor = host()?.editor
        if (editor) onEditorChange(editor.getHTML())
      })
    },
  )
  return {
    mail,
    scope,
    scopeAccountId,
    identities,
    showsFrom,
    getIdentity,
    onOpened,
    isRecipientsEmpty,
    moveRecipient,
    isBodyEmpty,
    isMailEmpty,
    isUntouched,
    isLoading,
    isDiscarding,
    saveState,
    keepAsNewDraft,
    leave,
    handOff,
    isOver: () => finished,
    payListDebt,
    sendMail,
    isSending,
    discardMail,
    onClosed,
    showScheduleModal,
    openScheduleModal,
    scheduleSend,
    remindAt,
    setRemindAt,
    openQuotedContent,
    openAttachment,
    attachFile,
    attachFromDrive,
    isUploading,
    trackUpload,
    uploadInlineImage,
    editorExtensions,
    appendEmoji,
    editorContent,
    onEditorChange,
  }
}
