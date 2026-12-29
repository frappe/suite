export const INLINE_PARTS = '/api/method/suite.mail.api.mail.get_attachment'

const withheld = () => [
  "default-src 'none'",
  `img-src ${window.location.origin}${INLINE_PARTS} data: blob:`,
  'font-src data: blob:',
  "style-src 'unsafe-inline'",
]

export const mailDocumentPolicy = (withholdRemote: boolean, nonce?: string): string => {
  const policy = [
    ...(withholdRemote ? withheld() : []),
    `script-src ${nonce ? `'nonce-${nonce}'` : "'none'"}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')
  const prefetch = withholdRemote ? '<meta http-equiv="x-dns-prefetch-control" content="off">' : ''
  return `<meta http-equiv="Content-Security-Policy" content="${policy}">${prefetch}`
}

export const scriptNonce = (): string =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
