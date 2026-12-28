export const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  )

export const wholeStyleSheet = (css: string) => css.replace(/<(?=[/!\w])/g, '\\3c ')

export const inertHtml = (html: string) => {
  const template = document.createElement('template')
  template.innerHTML = html
  return template.content
}

export const imagePrintDocument = (title: string, src: string) => `
  <html>
    <head>
      <title>${escapeHtml(title)}</title>
      <style>
        body { margin: 0; display: flex; justify-content: center; align-items: center; min-height: 100vh; }
        img { max-width: 100%; height: auto; }
        @media print { body { margin: 0; } img { max-width: 100%; height: auto; } }
      </style>
    </head>
    <body>
      <img src="${escapeHtml(src)}" />
    </body>
  </html>
`

const NAMED_ENTITIES = new Map<string, string>([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', '\u00a0'],
])

const ENTITY = /&(?:#(\d+)|#[xX]([\da-fA-F]+)|([a-zA-Z]+));/g

export const decodeHtmlEntities = (s: string) =>
  s.replace(ENTITY, (entity, decimal, hex, name) => {
    if (name) return NAMED_ENTITIES.get(name.toLowerCase()) ?? entity
    const code = Number.parseInt(decimal ?? hex, decimal ? 10 : 16)
    return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity
  })

const BRACKETED_ADDRESS = /<([^<>\s]+@[^<>\s]+)>/g

export const escapeBracketedAddresses = (html: string) =>
  html.replace(BRACKETED_ADDRESS, '<b>&lt;$1&gt;</b>')

export const plainTextToHtml = (text: string) =>
  escapeHtml(text.replace(/\r\n?/g, '\n'))
    .split('\n')
    .map((line) => line.replace(/^ +/, (run) => '&nbsp;'.repeat(run.length)))
    .join('<br>')

export const hasHtmlContent = (content: string | null | undefined): boolean => {
  if (!content) return false
  return /<(html|head|body|div|p|span|table|td|tr|a|img|br|hr|h[1-6]|ul|ol|li|strong|em|b|i|font|style)[^>]*>/i.test(
    content,
  )
}
