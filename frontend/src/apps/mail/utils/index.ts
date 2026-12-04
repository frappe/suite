import * as cheerio from 'cheerio'
import { toast } from 'frappe-ui'
import { File, Paperclip } from 'lucide-vue-next'
import { watchEffect } from 'vue'

import AudioIcon from '@/apps/mail/components/Icons/AudioIcon.vue'
import ImageIcon from '@/apps/mail/components/Icons/ImageIcon.vue'
import PDFIcon from '@/apps/mail/components/Icons/PDFIcon.vue'
import VideoIcon from '@/apps/mail/components/Icons/VideoIcon.vue'
import { FOLDER_ICON_CLASS_MAP, FOLDER_ICON_MAP } from '@/apps/mail/constants'
import type { ComposeMailData, Mail, MailboxData, Recipient } from '@/apps/mail/types'
import dayjs from '@/apps/mail/utils/dayjs'
import { preserveEditorColors } from '@/apps/mail/utils/editorColors'
import { flattenMentions } from '@/apps/mail/utils/mentions'
import {
  forgetRemoval,
  rememberRemoval,
  sendRemoval,
  type PendingRemoval,
} from '@/apps/mail/utils/pendingRemovals'
import { awaitRuns, claimRuns, offerRun, type Run } from '@/apps/mail/utils/runningActs'
import { reportMutationError } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

export const toTitleCase = (str: string) =>
  str
    ?.toLowerCase()
    .split(' ')
    .map(function (word: string) {
      return word.charAt(0).toUpperCase().concat(word.substr(1))
    })
    .join(' ') || ''

export const formatGb = (gb?: number | null) =>
  gb == null ? '—' : __('{0} GB', [String(Math.round(gb * 100) / 100)])

export const formatBytes = (bytes: number) => {
  if (!+bytes) return '0 Bytes'

  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB']

  const i = Math.floor(Math.log(bytes) / Math.log(k))

  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`
}

export const raiseToast = (
  message: string,
  type = 'success',
  action?: { label: string; onClick: () => void },
  duration?: number,
  secondaryAction?: { label: string; onClick: () => void },
) => {
  if (type === 'success') {
    const options: NonNullable<Parameters<typeof toast.success>[1]> = {
      action,
      duration,
      cancel: secondaryAction,
    }
    if (action && secondaryAction) {
      options.classes = {
        cancelButton: '!ml-auto mr-1 h-7 shrink-0 rounded-4 bg-transparent !transition-colors',
        actionButton: '!ml-0',
      }
    }
    return toast.success(message, action || duration || secondaryAction ? options : undefined)
  }

  const div = document.createElement('div')
  div.innerHTML = message
  const text =
    div.textContent || div.innerText || __('Could not perform the action. Try again later.')
  toast.error(text)
}

export function raiseError(error: unknown): void {
  if (typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError')
    return
  const cause =
    error instanceof Error
      ? error
      : new Error(
          typeof error === 'object' &&
            error !== null &&
            'message' in error &&
            typeof error.message === 'string'
            ? error.message
            : typeof error === 'string'
              ? error
              : __('Could not complete the action. Try again later.'),
        )
  reportMutationError(
    (cause instanceof TransportError && cause.type !== 'NetworkError') ||
      (typeof error === 'object' && error !== null && 'messages' in error)
      ? cause
      : new Error(__('Could not complete the action')),
  )
}

export const raisePromiseToast = async (
  action: () => Promise<unknown>,
  loading: string,
  success: string,
  undoAction?: () => void,
) => {
  endSlowToast()
  toast.dismiss()
  const id = toast.loading(loading)
  try {
    const result = await action()
    toast.dismiss(id)
    toast.success(
      success,
      undoAction ? { action: { label: __('Undo'), onClick: undoAction } } : undefined,
    )
    return result
  } catch (error) {
    toast.dismiss(id)
    raiseError(error)
  }
}

export const afterLanding = (forward: Promise<unknown>, undo: () => void) => () =>
  void forward.then(undo, () => {})

let undoing: Promise<unknown> = Promise.resolve()

export const undoOnClick =
  (
    forward: Promise<unknown>,
    restore: (inverted: Promise<void>) => void,
    inverse: () => Promise<unknown>,
  ) =>
  () => {
    const inverted = forward.then(
      () => inverse().then(() => {}),
      () => {},
    )
    undoing = Promise.all([undoing, inverted.catch(() => {})])
    restore(inverted)
  }

export const afterUndoing = <T>(send: () => Promise<T>): Promise<T> => undoing.then(send)

export type ToastTiming<T = unknown> =
  { onClick: string } | { onAnswer: string | ((result: T) => string) }

const SLOW_MS = 1500
// As suite/mail/conversation_actions.py BACKGROUND_OVER: past it, an action runs as a job.
export const BACKGROUND_OVER = 200

const slowText = (runs: Run[]) => {
  const total = runs.reduce((sum, run) => sum + run.total, 0)
  const done = runs.reduce((sum, run) => sum + run.done, 0)
  const undoing = runs.some((run) => run.phase === 'undoing')
  if (!total) return undoing ? __('Putting back…') : __('Still working…')
  const counts = [done.toLocaleString(), total.toLocaleString()]
  return undoing
    ? __('Putting back {0} of {1} messages…', counts)
    : __('Updating {0} of {1} messages…', counts)
}

let endSlowToast = () => {}

// A toast that says an action is done while it is not, past a second and a half, gives way to one
// that says how far it is. Its Undo stops the action first. Answers whether it was shown, and
// whether its Undo was clicked.
const whileSlow = (
  replaces: () => string | number | undefined,
  undoAction?: () => void,
  delay = SLOW_MS,
) => {
  const runs = claimRuns()
  // An action the rows say is long opens on its progress at once, not on a success that isn't.
  if (runs.some((run) => run.total > BACKGROUND_OVER)) delay = 0
  let id: string | number | undefined
  let stopWatching = () => {}
  let undone = false
  const show = () => {
    const action =
      undoAction && !undone
        ? {
            label: __('Undo'),
            onClick: (event: MouseEvent) => {
              event.preventDefault()
              undone = true
              for (const run of runs) run.stop()
              show()
              undoAction()
            },
          }
        : undefined
    id = toast.loading(slowText(runs), { id, action, duration: Infinity })
  }
  let started = false
  const start = () => {
    if (started) return
    started = true
    const shown = replaces()
    if (shown !== undefined) toast.dismiss(shown)
    stopWatching = watchEffect(show)
  }
  let ended = false
  const timer = setTimeout(start, delay)
  awaitRuns((run) => {
    runs.push(run)
    if (ended || run.total <= BACKGROUND_OVER) return
    clearTimeout(timer)
    start()
  })
  const end = () => {
    ended = true
    clearTimeout(timer)
    stopWatching()
    if (id !== undefined) toast.dismiss(id)
    if (endSlowToast === end) endSlowToast = () => {}
    return { shown: id !== undefined, undone }
  }
  endSlowToast = end
  return Object.assign(end, { immediate: delay === 0 })
}

export const raiseOptimisticToast = <T>(
  forward: Promise<T>,
  timing: ToastTiming<T>,
  undoAction?: () => void,
  refused: (error: unknown) => void = raiseError,
) => {
  endSlowToast()
  toast.dismiss()
  const options = undoAction ? { action: { label: __('Undo'), onClick: undoAction } } : undefined
  if ('onClick' in timing) {
    let shown: string | number | undefined
    const end = whileSlow(() => shown, undoAction)
    if (!end.immediate) shown = toast.success(timing.onClick, options)
    void forward.then(
      () => {
        const slow = end()
        if (slow.shown && !slow.undone) toast.success(timing.onClick, options)
      },
      (error) => {
        end()
        if (shown !== undefined) toast.dismiss(shown)
        refused(error)
      },
    )
    return
  }
  const { onAnswer } = timing
  const end = whileSlow(() => undefined, undoAction)
  void forward.then(
    (result) => {
      if (!end().undone)
        toast.success(typeof onAnswer === 'string' ? onAnswer : onAnswer(result), options)
    },
    (error) => {
      end()
      refused(error)
    },
  )
}

// The toast of an action that was still running when the page loaded: it says how far the action
// is from the start, and once it is done, offers its Undo.
export const raiseResumedToast = (
  run: Run,
  outcome: Promise<{ state: string }>,
  undoAfter: () => Promise<unknown>,
) => {
  endSlowToast()
  offerRun(run)
  const end = whileSlow(
    () => undefined,
    () => {},
    0,
  )
  void outcome.then(
    ({ state }) => {
      const { undone } = end()
      if (undone || state === 'undone') return void toast.success(__('Changes undone'))
      toast.success(__('{0} messages updated', [run.total.toLocaleString()]), {
        action: {
          label: __('Undo'),
          onClick: () => raiseOptimisticToast(undoAfter(), { onClick: __('Changes undone') }),
        },
      })
    },
    (error) => {
      end()
      raiseError(error)
    },
  )
}

export const raisePerAccountToast = <T>(
  settled: Promise<PromiseSettledResult<T>[]>,
  timing: ToastTiming<T[]>,
  undoAction: () => void,
) => {
  let someLanded = false
  const forward = settled.then((results) => {
    const failure = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
    someLanded = results.some((r) => r.status === 'fulfilled')
    if (failure) throw failure.reason
    return results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))
  })
  raiseOptimisticToast(forward, timing, undoAction, (error) => {
    if (!someLanded) return raiseError(error)
    toast.error(
      (error instanceof TransportError &&
      error.type !== 'NetworkError' &&
      error.type !== 'AbortError'
        ? __(error.message)
        : null) || __('Could not complete the action'),
      { action: { label: __('Undo'), onClick: undoAction } },
    )
  })
}

export const commitAfterUndo = ({
  message,
  removal,
  restore,
  onSent,
  onFailed = raiseError,
  undoSlot,
}: {
  message: string
  removal: PendingRemoval
  restore: () => void
  onSent?: () => void
  onFailed?: (error: unknown) => void
  undoSlot?: { set: (action: () => void) => void; retire: (action: () => void) => void }
}) => {
  const remembered = rememberRemoval(removal)
  let settled = false
  const settle = (keep: boolean) => {
    if (settled) return
    settled = true
    undoSlot?.retire(undo)
    if (keep) {
      forgetRemoval(remembered)
      toast.dismiss(shown)
      return restore()
    }
    void sendRemoval(removal)
      .then(onSent, (error) => {
        restore()
        onFailed(error)
      })
      .finally(() => forgetRemoval(remembered))
  }
  const undo = () => settle(true)
  toast.dismiss()
  undoSlot?.set(undo)
  const shown = toast.success(message, {
    action: { label: __('Undo'), onClick: undo },
    onAutoClose: () => settle(false),
    onDismiss: () => settle(false),
  })
}

export const copyToClipBoard = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text)
    raiseToast(__('Copied to clipboard'))
  } catch {
    raiseToast(__('Could not copy'), 'error')
  }
}

export function getGroupedRecipients(
  recipients: Recipient[],
  formatToString: false,
  showEmail?: boolean,
): { to: Recipient[]; cc: Recipient[]; bcc: Recipient[] }
export function getGroupedRecipients(
  recipients: Recipient[],
  formatToString?: true,
  showEmail?: boolean,
): { to: string; cc: string; bcc: string }
export function getGroupedRecipients(
  recipients: Recipient[],
  formatToString = true,
  showEmail = false,
) {
  const to = []
  const cc = []
  const bcc = []

  for (const r of recipients) {
    if (r.type === 'To') to.push(formatToString ? r : { ...r })
    else if (r.type === 'Cc') cc.push(formatToString ? r : { ...r })
    else if (r.type === 'Bcc') bcc.push(formatToString ? r : { ...r })
  }

  if (!formatToString) return { to, cc, bcc }

  const format = (list: Recipient[]) =>
    list
      ?.map(({ display_name, email }) =>
        showEmail && display_name ? `${display_name} <${email}>` : display_name || email,
      )
      .join(', ')

  return {
    to: format(to),
    cc: format(cc),
    bcc: format(bcc),
  }
}

export const getFormattedRecipients = (mailRecipients: Recipient[]) => {
  const groupedRecipients = getGroupedRecipients(mailRecipients)

  let formattedRecipients = ''
  if (groupedRecipients.to) formattedRecipients += __('To:') + ` ${groupedRecipients.to} `
  if (groupedRecipients.cc) formattedRecipients += __('Cc:') + ` ${groupedRecipients.cc} `
  if (groupedRecipients.bcc) formattedRecipients += __('Bcc:') + ` ${groupedRecipients.bcc} `
  return formattedRecipients
}

export const getFormattedDate = (date: Date | string, omitDate = false) => {
  const dateObj = dayjs(date)
  const isCurrentYear = dateObj.year() === dayjs().year()
  if (omitDate) return dateObj.format(isCurrentYear ? 'MMMM' : 'MMMM YYYY')
  if (dateObj.isToday()) return __('Today')
  if (dateObj.isYesterday()) return __('Yesterday')
  return dateObj.format(isCurrentYear ? 'D MMMM' : 'D MMMM YYYY')
}

export const getTheme = (status: string | null | undefined) => {
  switch (status) {
    case 'Draft':
      return 'gray'
    case 'Completed':
      return 'green'
    case 'Failed':
    case 'Cancelled':
      return 'red'
    default:
      return 'blue'
  }
}

export const extractQuotedContent = (htmlBody?: string) => {
  if (!htmlBody) return { quoted_content: '', html_body: '' }

  const parser = new DOMParser()
  const doc = parser.parseFromString(htmlBody, 'text/html')

  const topLevelDiv = Array.from(doc.body.children).find(
    (el) =>
      el.tagName.toLowerCase() === 'div' &&
      (el.classList.contains('frappe_mail_quote') || el.classList.contains('frappe_mail_fwd')),
  )

  let quoted_content = ''
  if (topLevelDiv) {
    quoted_content = topLevelDiv.outerHTML
    topLevelDiv.remove()
  }

  return { quoted_content, html_body: doc.body.innerHTML }
}

export const composeOfDraft = (mail: Mail): ComposeMailData => {
  const { to, cc, bcc } = getGroupedRecipients(mail.recipients, false)
  const asDraft = (recipients: Recipient[]) =>
    recipients.map(({ email, display_name }) => ({
      email,
      display_name: display_name ?? undefined,
    }))
  return {
    name: mail.name,
    id: mail.id,
    from_email: mail.from_email,
    to: asDraft(to),
    cc: asDraft(cc),
    bcc: asDraft(bcc),
    subject: mail.subject || '',
    in_reply_to: mail.message_id,
    in_reply_to_id: mail.id,
    attachments: mail.attachments || [],
    ...extractQuotedContent(mail.html_body),
  }
}

export const isMac = navigator.platform.toUpperCase().includes('MAC')

export const isOverlayPresent = () =>
  !!document.querySelector(
    '[role="dialog"]:not([role="alert"]), [role="alertdialog"], .modal-open, [data-state="open"]:not([data-reka-collection-item]), [data-attachment-viewer]',
  )

export const shouldIgnoreKeypress = (
  e: KeyboardEvent,
  allowCtrlAndMeta: boolean = false,
): boolean => {
  if (isOverlayPresent()) return true

  if (!allowCtrlAndMeta && (e.ctrlKey || e.metaKey)) return true

  const target = e.target
  if (!(target instanceof HTMLElement)) return e.altKey
  return (
    (target instanceof HTMLInputElement && target.type !== 'checkbox') ||
    target.tagName === 'TEXTAREA' ||
    target.isContentEditable ||
    e.altKey
  )
}

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)

const isDomain = (s: string) =>
  /^@(?=.{1,253}$)(?!-)[A-Za-z0-9-]{1,63}(?<!-)(?:\.(?!-)[A-Za-z0-9-]{1,63}(?<!-))+$/.test(s)

export const isEmailOrDomain = (s: string) => isEmail(s) || isDomain(s)

export const matchesScreenedValue = (email: string, value: string) => {
  const normalizedEmail = (email ?? '').trim().toLowerCase()
  const normalizedValue = (value ?? '').trim().toLowerCase()
  if (!normalizedEmail || !normalizedValue) return false

  if (normalizedValue.startsWith('@')) {
    return normalizedEmail.split('@').pop() === normalizedValue.slice(1)
  }

  return normalizedEmail === normalizedValue
}

export const getFileIcon = (type?: string) => {
  if (!type) return Paperclip
  if (type?.startsWith('image/')) return ImageIcon
  if (type === 'application/pdf') return PDFIcon
  if (type?.startsWith('video/')) return VideoIcon
  if (type?.startsWith('audio/')) return AudioIcon

  return File
}

export const randomString = (length: number) => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  let result = ''
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return result
}

export const processInlineImages = (mail: ComposeMailData, { sending = false } = {}) => {
  const htmlBody = mail.html_body! + mail.quoted_content
  const $ = cheerio.load(htmlBody)

  preserveEditorColors($)

  if (sending) flattenMentions($)

  const regularAttachments = mail.attachments?.filter((a) => a.disposition !== 'inline') || []
  const inlineAttachments = mail.attachments?.filter((a) => a.disposition === 'inline') || []
  const processedAttachments = [...regularAttachments]

  $('img').each((_, img) => {
    const $img = $(img)
    const src = $img.attr('src')
    if (!src) return

    const cid = $img.attr('data-cid')
    if (!cid) return

    $img.attr('src', `cid:${cid}`)

    if (src.startsWith('/files') || src.startsWith('/private/files')) {
      processedAttachments.push({ file_url: src, disposition: 'inline', cid })
      return
    }

    const url = new URL(src, window.location.origin)
    const blob_id = url.searchParams.get('blob_id')
    if (!blob_id) return

    const attachment = inlineAttachments.find((a) => a.blob_id === blob_id)
    if (attachment) processedAttachments.push({ ...attachment, cid })
  })

  return { html_body: $.html(), attachments: processedAttachments }
}

export const extractNameFromEmail = (email: string) =>
  email
    .split('@')[0]
    .replace(/[._-]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())

export function turnsOffLine(running: string) {
  if (running === 'vacation') {
    return __('This turns off auto-reply.')
  }

  if (running === 'frappe_mail_automation') {
    return __('This turns off folder automation.')
  }

  return __('This turns off your rule “{0}”.', [running])
}

export { decodeHtmlEntities, hasHtmlContent, plainTextToHtml } from '@/apps/mail/utils/html'
export { analyzeRemoteAssets, blockRemoteAssets } from '@/apps/mail/utils/remoteAssets'

export const getIcon = (mailbox: {
  _name?: string
  icon?: string | null
  role?: string | null
}) => {
  if (mailbox.icon === 'spam') return 'mail-warning'
  if (mailbox.icon) return mailbox.icon
  const icon = Object.entries(FOLDER_ICON_MAP).find(([role]) => role === mailbox.role)?.[1]
  if (icon !== undefined) return icon
  return 'folder'
}

export const getIconClass = (icon: string) =>
  Object.entries(FOLDER_ICON_CLASS_MAP).find(([name]) => name === icon)?.[1] ?? `lucide-${icon}`

export const getMailboxName = (mailbox: MailboxData) => mailbox._name

const DOWNLOAD_URL_TTL = 60_000

export const revokeObjectUrlAfterDownload = (url: string) => {
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_TTL)
}

export const downloadUrlAsFile = (url: string, filename: string) => {
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  revokeObjectUrlAfterDownload(url)
}
