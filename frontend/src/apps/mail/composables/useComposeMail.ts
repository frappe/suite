import type { Transaction } from '@tiptap/pm/state'
import { watchDebounced } from '@vueuse/core'
import { toast } from 'frappe-ui'
import { Mention } from 'frappe-ui/editor'
import { computed, effectScope, inject, nextTick, onScopeDispose, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { api, client, useMutation, type InputOf, type OutputOf } from '@/api'
import { useDriveDialogs } from '@/apps/drive'
import { getAttachmentUrl } from '@/apps/mail/resources'
import type {
  Attachment,
  ComposeMailData,
  DraftRecipient,
  Identity,
  UserResource,
} from '@/apps/mail/types'
import {
  commitAfterUndo,
  downloadUrlAsFile,
  formatBytes,
  raiseError,
  raiseToast,
} from '@/apps/mail/utils'
import { injectAccountScope, type AccountScope } from '@/apps/mail/utils/accountScope'
import {
  useComposeMail as useComposeRequest,
  useDiscardingDrafts,
  useListReload,
  useUndo,
} from '@/apps/mail/utils/composables'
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
        descendants: (fn: (node: any) => void) => void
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
  isUploading?: () => boolean
  uploadInlineImage: typeof uploadFunction
}

class UnsentImageError extends Error {}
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

  let disposed = false
  const { requestCompose } = useComposeRequest()
  const { requestListReload } = useListReload()
  const { holdDraft, releaseDraft, restoreDraft } = useDiscardingDrafts()
  onScopeDispose(() => (disposed = true))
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
  })
  const originalMail = ref<ComposeMailData>()
  const updateOriginalMail = (saved = JSON.stringify(mail)) =>
    (originalMail.value = { ...JSON.parse(saved), id: mail.id })
  const isDraftUpdated = computed(() => JSON.stringify(mail) !== JSON.stringify(originalMail.value))

  const isRecipientsEmpty = computed(() => [mail.to, mail.cc, mail.bcc].every((d) => !d.length))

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

  const isSavingDraft = ref(false)
  const isDiscarding = ref(false)
  const isSaveFailed = ref(false)

  let discarded = false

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
  let pendingSave: Promise<void> | undefined
  const isSending = ref(false)
  let submitted = false
  let heldFocus = false
  const holdKeys = (e: KeyboardEvent) => {
    if (!isSending.value || !heldFocus) return
    const focused = document.activeElement
    if (!focused || focused === document.body) e.stopPropagation()
  }
  window.addEventListener('keydown', holdKeys, true)
  onScopeDispose(() => window.removeEventListener('keydown', holdKeys, true))
  let saving: Promise<void> | undefined
  const saveDraft = (): Promise<void> => {
    if (pendingSave) return saving ?? Promise.resolve()
    return (saving = saveNow())
  }
  const saveNow = async () => {
    if (
      isSending.value ||
      submitted ||
      discarded ||
      !isDraftUpdated.value ||
      isLoading.value ||
      isDiscarding.value
    )
      return
    isSavingDraft.value = true
    pendingSave = mail.id
      ? updateDraftSubmit({
          submit: false,
        })
      : !isMailEmpty.value
        ? createMailSubmit({
            save_as_draft: true,
          })
        : Promise.resolve()
    try {
      await pendingSave
      isSaveFailed.value = false
    } catch {
      isSaveFailed.value = true
      if (!isOpen()) keepUnsavedDraft()
    } finally {
      isSavingDraft.value = false
      pendingSave = undefined
    }
    if (!isSaveFailed.value && !isOpen()) await saveDraft()
  }
  watchDebounced(
    mail,
    () => {
      if (disposed || options.autosave === false || isUntouched.value) return
      saveDraft()
    },
    {
      debounce: 2000,
    },
  )

  const onOpened = () => (mailDetails?.restored ? void saveDraft() : updateOriginalMail())

  const undoSendWindowMs = (period?: number | null) =>
    (period ?? undoSendPeriodOf(user.data)) * 1000

  const sendMode = ref<'undo' | 'scheduled'>('undo')
  let sentAs = scopeAccountId.value
  const sendMail = async (sendAt?: string) => {
    if (isSending.value || submitted) return
    if (isUploading.value) {
      const message = __('Wait for attachments to finish uploading')
      if (sendAt) throw new Error(message)
      return raiseToast(message, 'error')
    }
    if (isRecipientsEmpty.value) {
      const message = __('Add at least one recipient')
      if (sendAt) throw new Error(message)
      return raiseToast(message, 'error')
    }
    sendMode.value = sendAt ? 'scheduled' : 'undo'
    isSavingDraft.value = false
    heldFocus = !!options.root()?.contains(document.activeElement)
    isSending.value = true
    try {
      await pendingSave
      sentAs = scopeAccountId.value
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
      submitted = true
      close()
    } catch (error) {
      if (sendAt) throw error
      if (error instanceof UnsentImageError) raiseToast(error.message, 'error')
    } finally {
      isSending.value = false
      if (!submitted && heldFocus) void nextTick(() => host()?.editor?.commands.focus())
    }
  }
  const keepUnsavedDraft = () => {
    const draft: ComposeMailData = JSON.parse(JSON.stringify(mail))
    const account = scopeAccountId.value
    toast.error(__('Draft not saved'), {
      description: __('Your changes are kept here until you reopen the draft'),
      duration: Infinity,
      action: {
        label: __('Reopen'),
        onClick: () => requestCompose({ ...draft, account, restored: true }),
      },
    })
  }
  const discardMail = async () => {
    isDiscarding.value = true
    try {
      await pendingSave
    } catch {}
    const draft: ComposeMailData = JSON.parse(JSON.stringify(mail))
    const account = scopeAccountId.value
    const thread = isInThread && draft.id ? router.currentRoute.value.fullPath : undefined
    discarded = true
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
    isSavingDraft.value = false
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

  const undoSend = useMutation(api.mail.scheduled.cancel)
  async function undoSendSubmit({ account, id }: { account: string; id: string }) {
    const input: InputOf<typeof api.mail.scheduled.cancel> = {
      account,
      id,
    }
    await undoSend.run(input)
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
    result: OutputOf<typeof api.mail.messages.create>,
    sent: string,
  ) => {
    const { id, status, error, thread_id } = result
    if (id && mail.id && mail.id !== id) formerIds.add(mail.id)
    if (id) mail.id = id
    if (error) {
      const failure = new Error(error)
      if (!isSending.value) raiseError(failure)
      else if (sendMode.value === 'undo')
        toast.error(__('Message not sent'), { description: error })
      throw failure
    }
    updateOriginalMail(sent)
    if (status === 'Submitted') forgetShownDraft()
    if (isDiscarding.value) return
    confirmResult(result)
    if (status === 'Submitted' && options.showSent) {
      listOwesReload = false
      await options.showSent().catch(reloadMails)
      return
    }
    if (!isInThread || status === 'Submitted') reloadMails()
    else if (status === 'Drafted') {
      listOwesReload = true
      if (thread_id && id) {
        shownInList = { account: scopeAccountId.value, threadId: thread_id }
        showDraftInList(scopeAccountId.value, thread_id, id, mail.html_body)
      }
    }
  }
  type SendResult = OutputOf<typeof api.mail.messages.create>
  type RefusedRecipient = SendResult['refused_recipients'][number]
  const confirmResult = (result: SendResult) => {
    const { status, refused_recipients: refused = [] } = result
    if (isOpen() && status !== 'Submitted') return
    if (status === 'Drafted' && isSavingDraft.value) raiseToast(__('Draft saved'))
    if (status !== 'Submitted') return
    if (!isSentToNobody(refused)) confirmSent(result)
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
  const confirmSent = ({ thread_id, submission_id, send_at, undo_send_period }: SendResult) => {
    if (send_at && submission_id && sendMode.value === 'undo')
      offerUndoSend(
        sentAs,
        submission_id,
        undoSendWindowMs(undo_send_period),
        thread_id ?? undefined,
      )
    else if (send_at && sendMode.value === 'scheduled')
      raiseToast(__('Send scheduled'), 'success', {
        label: __('View'),
        onClick: () => router.push(`${accountPath()}/outbox`),
      })
    else raiseToast(__('Message sent'), 'success', viewSentAction(thread_id))
  }

  const writes = effectScope(true)
  const createMail = writes.run(() => useMutation(api.mail.messages.create))!
  async function createMailSubmit({
    save_as_draft,
    send_at,
    undo_send,
  }: {
    save_as_draft: boolean
    send_at?: string
    undo_send?: boolean
  }) {
    const body = await outgoingBody({ sending: !save_as_draft })
    const input: InputOf<typeof api.mail.messages.create> = {
      account: scopeAccountId.value,
      from_email: mail.from_email,
      to: mail.to,
      cc: mail.cc,
      bcc: mail.bcc,
      subject: mail.subject,
      in_reply_to: mail.in_reply_to,
      in_reply_to_id: mail.in_reply_to_id,
      forwarded_from_id: mail.forwarded_from_id,
      ...body,
      from_name: getIdentity(mail.from_email)?._name ?? '',
      save_as_draft,
      send_at,
      undo_send,
      remind_at: save_as_draft ? undefined : remindAt.value,
    }
    const sent = JSON.stringify(mail)
    const result = await createMail.run(input)
    await onMailUpdateSuccess(result, sent)
  }
  const updateDraft = writes.run(() => useMutation(api.mail.messages.updateDraft))!
  async function outgoingBody({ sending }: { sending: boolean }) {
    let failures = new Map<string, unknown>()
    if (!options.isUploading?.()) {
      const uploads = await uploadEmbeddedImages(
        mail.html_body + mail.quoted_content,
        uploadEmbeddedImage,
      )
      failures = uploads.failures
      if (uploads.uploaded) {
        const editor = host()?.editor
        if (editor) {
          editor.commands.command(({ tr }) => uploads.inDocument(tr.setMeta('addToHistory', false)))
        } else mail.html_body = uploads.inHtml(mail.html_body)
        mail.quoted_content = uploads.inHtml(mail.quoted_content)
      }
    }
    const [unsent] = sending ? embeddedImagesIn(mail.html_body + (mail.quoted_content ?? '')) : []
    if (unsent) {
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
          : __('{0} did not upload, so the message was not sent. Try again, or remove it.', [
              image,
            ]),
      )
    }
    return processInlineImages(mail, { sending })
  }
  const uploadEmbeddedImage = async (file: File) => {
    const limit = user.data?.max_attachment_size
    if (limit && file.size > limit) throw new OversizedImageError(file.size, limit)
    return options.uploadInlineImage(file)
  }
  async function updateDraftSubmit({
    submit,
    send_at,
    undo_send,
  }: {
    submit: boolean
    send_at?: string
    undo_send?: boolean
  }) {
    const body = await outgoingBody({ sending: submit })
    const input: InputOf<typeof api.mail.messages.updateDraft> = {
      account: scopeAccountId.value,
      id: mail.id,
      from_email: mail.from_email,
      to: mail.to,
      cc: mail.cc,
      bcc: mail.bcc,
      subject: mail.subject,
      ...body,
      from_name: getIdentity(mail.from_email)?._name ?? '',
      submit,
      send_at,
      undo_send,
      remind_at: submit ? remindAt.value : undefined,
    }
    const sent = JSON.stringify(mail)
    const result = await updateDraft.run(input)
    await onMailUpdateSuccess(result, sent)
  }
  const isLoading = computed(() => createMail.isPending || updateDraft.isPending)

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
  const attachingFromDrive = ref(0)
  const attachFromDrive = async () => {
    const files = await driveDialogs.pickFiles({
      title: __('Attach from Drive'),
      action: __('Attach'),
    })
    if (!files?.length) return
    attachingFromDrive.value++
    try {
      const attached = await client.mutation(api.mail.attachments.fromDrive, {
        nodes: files.map(({ name }) => name),
      })
      for (const file of attached) attachFile(file)
    } catch {
    } finally {
      attachingFromDrive.value--
    }
  }
  const isUploading = computed(() => !!options.isUploading?.() || attachingFromDrive.value > 0)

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
      image: CustomImageExtension.configure({ uploadFunction: options.uploadInlineImage }),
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
    updateOriginalMail,
    onOpened,
    isDraftUpdated,
    isRecipientsEmpty,
    moveRecipient,
    isBodyEmpty,
    isMailEmpty,
    isUntouched,
    isLoading,
    isSavingDraft,
    isSaveFailed,
    isDiscarding,
    saveDraft,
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
    editorExtensions,
    appendEmoji,
    editorContent,
    onEditorChange,
  }
}
