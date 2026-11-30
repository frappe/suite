const REMOTE_URL = /^\s*(?:https?:)?\/\//i
const REMOTE_CSS_URL = /url\(\s*['"]?(?:https?:)?\/\//i
const REMOTE_CSS_IMPORT =
  /(@import\s*)(["'])\s*(?:https?:)?\/\/(?:(?!\2)[^\\\n\r\f]|\\(?:[\s\S]|$))*(?:\2|(?=[\n\r\f])|$)/gi

const blankRemoteCssUrls = (css: string) =>
  css
    .replace(/url\(\s*(['"]?)(?:https?:)?\/\/[^'")]*\1\s*\)/gi, 'url()')
    .replace(REMOTE_CSS_IMPORT, '$1""')

const hasRemoteCss = (css: string) =>
  REMOTE_CSS_URL.test(css) || css.replace(REMOTE_CSS_IMPORT, '') !== css

export const analyzeRemoteAssets = (html?: string) => {
  if (!html) return { images: 0, hasRemote: false }

  const doc = new DOMParser().parseFromString(html, 'text/html')

  const images = Array.from(doc.querySelectorAll('img')).filter((img) =>
    REMOTE_URL.test(img.getAttribute('src') || ''),
  ).length

  const hasRemoteStyle =
    Array.from(doc.querySelectorAll('[style]')).some((el) =>
      hasRemoteCss(el.getAttribute('style') || ''),
    ) || Array.from(doc.querySelectorAll('style')).some((el) => hasRemoteCss(el.textContent || ''))

  return { images, hasRemote: images > 0 || hasRemoteStyle }
}

export const blockRemoteAssets = (html: string) => {
  const doc = new DOMParser().parseFromString(html, 'text/html')

  doc.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') || ''
    if (!REMOTE_URL.test(src)) return
    img.setAttribute('data-blocked-src', src)
    img.removeAttribute('src')
    img.setAttribute('data-blocked-image', '')
  })

  doc.querySelectorAll('[style]').forEach((el) => {
    const style = el.getAttribute('style') || ''
    const cleaned = blankRemoteCssUrls(style)
    if (cleaned !== style) el.setAttribute('style', cleaned)
  })

  doc.querySelectorAll('style').forEach((styleEl) => {
    const css = styleEl.textContent || ''
    const cleaned = blankRemoteCssUrls(css)
    if (cleaned !== css) styleEl.textContent = cleaned
  })

  return doc.documentElement.outerHTML
}
