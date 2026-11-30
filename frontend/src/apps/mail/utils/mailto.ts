import type { ComposeMailData, DraftRecipient } from '@/apps/mail/types'
import { escapeHtml } from '@/apps/mail/utils/html'

const decode = (value: string) => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

const recipients = (list: string | undefined): DraftRecipient[] =>
  (list ?? '')
    .split(',')
    .map((address) => decode(address).trim())
    .filter(Boolean)
    .map((email) => ({ email }))

const toHtml = (text: string) =>
  text
    .split(/\r?\n/)
    .map((line) => `<div>${escapeHtml(line) || '<br>'}</div>`)
    .join('')

export const parseMailto = (href: string): ComposeMailData | null => {
  if (!/^mailto:/i.test(href)) return null

  const target = href.slice('mailto:'.length)
  const separator = target.indexOf('?')
  const addresses = separator < 0 ? target : target.slice(0, separator)

  const headers = new Map<string, string>()
  for (const pair of (separator < 0 ? '' : target.slice(separator + 1)).split('&')) {
    if (!pair) continue
    const equals = pair.indexOf('=')
    const key = decode(equals < 0 ? pair : pair.slice(0, equals)).toLowerCase()
    if (!headers.has(key)) headers.set(key, equals < 0 ? '' : decode(pair.slice(equals + 1)))
  }

  const subject = headers.get('subject')
  const body = headers.get('body')

  const mail: ComposeMailData = {
    to: [...recipients(addresses), ...recipients(headers.get('to'))],
    cc: recipients(headers.get('cc')),
    bcc: recipients(headers.get('bcc')),
  }
  if (subject) mail.subject = subject
  if (body) mail.html_body = toHtml(body)
  return mail
}
