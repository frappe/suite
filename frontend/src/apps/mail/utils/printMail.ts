import { extractQuotedContent } from '@/apps/mail/utils'
import { containEmailHtml } from '@/apps/mail/utils/containEmailHtml'
import { inUserTimeZone } from '@/apps/mail/utils/datetime'
import { escapeHtml } from '@/apps/mail/utils/html'
import { mailDocumentPolicy } from '@/apps/mail/utils/mailDocumentPolicy'
import { sanitizeEmailHtml } from '@/apps/mail/utils/sanitizeEmail'

export interface PrintedMessage {
  from: string
  to: string
  cc: string
  bcc: string
  receivedAt: string
  body: string
  blockRemote: boolean
  attachments: readonly string[]
}

const PAGE_STYLE = `
  body { font: 13px/1.5 system-ui, -apple-system, 'Segoe UI', sans-serif; color: #171717; margin: 0; }
  h1 { font-size: 20px; font-weight: 600; margin: 0 0 16px; }
  .message { padding: 16px 0; border-top: 1px solid #e2e2e2; }
  .header { margin-bottom: 12px; break-inside: avoid; break-after: avoid; }
  .header div { color: #525252; }
  .header .from { color: #171717; font-weight: 600; }
  .header span { color: #7c7c7c; }
  .attachments { margin-top: 12px; color: #525252; }
  img { max-width: 100%; height: auto; }
  img[data-blocked-image] { display: none; }
  table { max-width: 100%; }
  pre, code { white-space: pre-wrap; }
  @page { margin: 16mm; }
`

const line = (label: string, value: string) =>
  value ? `<div><span>${escapeHtml(label)}:</span> ${escapeHtml(value)}</div>` : ''

const messageHeader = (message: PrintedMessage) => `<div class="header">
          <div class="from">${escapeHtml(message.from)}</div>
          ${line(__('To'), message.to)}
          ${line(__('Cc'), message.cc)}
          ${line(__('Bcc'), message.bcc)}
          ${line(__('Date'), inUserTimeZone(message.receivedAt).format('ddd, D MMM YYYY [at] h:mm A'))}
        </div>`

const printPage = (subject: string, messages: readonly PrintedMessage[]): string => {
  const title = escapeHtml(subject || __('[No Subject]'))
  const sections = messages
    .map((message) => {
      const body = containEmailHtml(sanitizeEmailHtml(message.body, message.blockRemote))
      const attachments = message.attachments.length
        ? `<div class="attachments">${escapeHtml(
            __('{0} attachments: {1}', [
              String(message.attachments.length),
              message.attachments.join(', '),
            ]),
          )}</div>`
        : ''
      return `<section class="message">
        ${messageHeader(message)}
        ${body}
        ${attachments}
      </section>`
    })
    .join('')
  const policy = mailDocumentPolicy(messages.some((message) => message.blockRemote))
  return `<!DOCTYPE html><html><head>${policy}<meta charset="utf-8"><title>${title}</title>
    <style>${PAGE_STYLE}</style></head><body><h1>${title}</h1>${sections}</body></html>`
}

const CONVERSATION_STYLE = `
  .label { color: #7c7c7c; margin: -12px 0 16px; }
  .message { break-inside: avoid-page; }
  @media screen {
    html { background: #ffffff; }
    body { padding: 32px; }
  }
`

const BODY_STYLE = `
  :host { display: block; }
  img { max-width: 100%; height: auto; }
  img[data-blocked-image] { display: none; }
  table { max-width: 100%; }
  pre, code { white-space: pre-wrap; }
  * { position: static !important; }
`

export const CONVERSATION_SANDBOX =
  'allow-modals allow-same-origin allow-popups allow-popups-to-escape-sandbox'

export const conversationPage = (
  subject: string,
  label: string,
  messages: readonly PrintedMessage[],
): string => {
  const heading = escapeHtml(subject || __('[No subject]'))
  const title = [heading, escapeHtml(label)].filter(Boolean).join(' · ')
  const articles = messages
    .map((message) => {
      const { quoted_content: quoted, html_body: written } = extractQuotedContent(message.body)
      const own = (quoted && written) || message.body
      const body = sanitizeEmailHtml(own, message.blockRemote)
      return `<article class="message">
        ${messageHeader(message)}
        <div class="body"><template><style>${BODY_STYLE}</style><div>${body}</div></template></div>
        <div class="attachments">${line(__('Attachments'), message.attachments.join(', '))}</div>
      </article>`
    })
    .join('')
  const policy = mailDocumentPolicy(messages.every((message) => message.blockRemote))
  return `<!DOCTYPE html><html><head>${policy}<meta charset="utf-8"><base target="_blank">
    <title>${title}</title><style>${PAGE_STYLE}${CONVERSATION_STYLE}</style></head>
    <body><h1>${heading}</h1>${label ? `<p class="label">${escapeHtml(label)}</p>` : ''}${articles}</body></html>`
}

const IMAGE_WAIT_MS = 10_000
const IMAGE_CHECK_MS = 50

export const drawBodies = async (page: Document): Promise<void> => {
  const images: HTMLImageElement[] = []
  page.querySelectorAll<HTMLTemplateElement>('.body > template').forEach((template) => {
    const root = template.parentElement!.attachShadow({ mode: 'open' })
    root.append(page.importNode(template.content, true))
    template.remove()
    images.push(...root.querySelectorAll('img'))
  })
  const deadline = Date.now() + IMAGE_WAIT_MS
  while (images.some((image) => image.src && !image.complete) && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, IMAGE_CHECK_MS))
}

let lastFrame: HTMLIFrameElement | undefined

export const printMessages = (subject: string, messages: readonly PrintedMessage[]) => {
  lastFrame?.remove()
  const frame = document.createElement('iframe')
  lastFrame = frame
  frame.setAttribute('aria-hidden', 'true')
  frame.setAttribute('sandbox', 'allow-modals allow-same-origin')
  frame.style.cssText = 'position: fixed; right: 0; bottom: 0; width: 0; height: 0; border: 0;'
  frame.srcdoc = printPage(subject, messages)
  frame.addEventListener('load', () => {
    const view = frame.contentWindow
    if (!view) return frame.remove()
    view.addEventListener('afterprint', () => frame.remove())
    view.focus()
    view.print()
  })
  document.body.append(frame)
}
