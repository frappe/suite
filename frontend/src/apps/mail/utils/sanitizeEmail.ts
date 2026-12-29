import DOMPurify, { type UponSanitizeAttributeHook, type UponSanitizeElementHook } from 'dompurify'

import { escapeBracketedAddresses, wholeStyleSheet } from '@/apps/mail/utils/html'
import { blockRemoteAssets } from '@/apps/mail/utils/remoteAssets'

const STYLE_WRAPPER = /<!--|-->|<!\[CDATA\[|\]\]>/g

const unwrapStyleSheet: UponSanitizeElementHook = (node, { tagName }) => {
  if (tagName !== 'style') return
  node.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE && child.nodeValue)
      child.nodeValue = wholeStyleSheet(child.nodeValue.replace(STYLE_WRAPPER, ''))
  })
}

const MAIL_HEADERS = new Set(['content-type', 'content-language'])

const keepMailHeadersOnly: UponSanitizeAttributeHook = (_node, data) => {
  if (data.attrName === 'http-equiv' && !MAIL_HEADERS.has(data.attrValue.trim().toLowerCase()))
    data.keepAttr = false
}

const DOMPURIFY_CONFIG = {
  ALLOWED_TAGS: [
    'html',
    'head',
    'body',
    'title',
    'meta',
    'style',
    'table',
    'tbody',
    'thead',
    'tfoot',
    'tr',
    'td',
    'th',
    'div',
    'span',
    'p',
    'br',
    'strong',
    'b',
    'em',
    'i',
    'u',
    'mark',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'a',
    'img',
    'blockquote',
    'ul',
    'ol',
    'li',
    'pre',
    'code',
  ],
  ALLOWED_ATTR: [
    'style',
    'class',
    'id',
    'width',
    'height',
    'align',
    'valign',
    'cellpadding',
    'cellspacing',
    'colspan',
    'rowspan',
    'border',
    'bgcolor',
    'color',
    'href',
    'src',
    'alt',
    'title',
    'target',
    'data-type',
    'data-id',
    'data-label',
    'data-list',
    'data-email-footer',
    'data-fixed-palette',
    'type',
    'xmlns',
    'content',
    'name',
    'http-equiv',
    'charset',
  ],
  FORBID_ATTR: ['data-mail-date'],
  KEEP_CONTENT: true,
  ALLOW_UNKNOWN_PROTOCOLS: false,
  WHOLE_DOCUMENT: true,
  ADD_TAGS: ['meta', 'style', 'pre', 'code'],
  ADD_ATTR: ['cellpadding', 'cellspacing', 'border', 'bgcolor', 'xmlns', 'charset'],
  REMOVE_EMPTY: false,
}

const QUOTE_CONFIG = {
  USE_PROFILES: { html: true },
  ADD_ATTR: ['target'],
  FORBID_TAGS: ['form'],
}

const mailPurifier = DOMPurify(window)
mailPurifier.addHook('uponSanitizeElement', unwrapStyleSheet)
mailPurifier.addHook('uponSanitizeAttribute', keepMailHeadersOnly)

export const sanitizeEmailHtml = (html: string, blockRemote: boolean): string => {
  const sanitized = mailPurifier.sanitize(escapeBracketedAddresses(html), DOMPURIFY_CONFIG)
  return blockRemote ? blockRemoteAssets(sanitized) : sanitized
}

export const sanitizeMailToQuote = (html: string): string =>
  mailPurifier.sanitize(escapeBracketedAddresses(html), { ...QUOTE_CONFIG, WHOLE_DOCUMENT: true })

export const sanitizeQuote = (html: string): string => mailPurifier.sanitize(html, QUOTE_CONFIG)
