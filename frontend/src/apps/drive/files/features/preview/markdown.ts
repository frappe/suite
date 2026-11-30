import DOMPurify from 'dompurify'
import { Marked } from 'marked'

const PLACE_PREFIX = 'md-'

let usedIds = new Map<string, number>()

const markdown = new Marked({
  gfm: true,
  renderer: {
    html: ({ text, block }) => (block ? `<p>${escapeHtml(text)}</p>` : escapeHtml(text)),
    heading({ tokens, depth }) {
      const inner = this.parser.parseInline(tokens)
      return `<h${depth} id="${PLACE_PREFIX}${uniqueId(slug(inner))}">${inner}</h${depth}>\n`
    },
  },
})

const purify = DOMPurify(window)

purify.addHook('afterSanitizeAttributes', (node) => {
  if (!(node instanceof Element)) return
  if (node.tagName === 'A') {
    const href = node.getAttribute('href')
    if (href === null) node.replaceWith(...node.childNodes)
    else if (href.startsWith('#')) node.removeAttribute('target')
    else {
      node.setAttribute('target', '_blank')
      node.setAttribute('rel', 'noopener noreferrer')
    }
  } else if (node.tagName === 'IMG') {
    if (isRemoteImage(node.getAttribute('src'))) {
      node.setAttribute('referrerpolicy', 'no-referrer')
      node.setAttribute('loading', 'lazy')
    } else {
      node.replaceWith(node.getAttribute('alt') ?? '')
    }
  }
})

export function renderMarkdown(text: string): string {
  usedIds = new Map()
  return purify.sanitize(markdown.parse(text, { async: false }), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['style', 'form'],
    FORBID_ATTR: ['style'],
  })
}

export function placeFor(root: ParentNode, href: string): HTMLElement | null {
  let place: string
  try {
    place = decodeURIComponent(href.replace(/^#/, ''))
  } catch {
    return null
  }
  const id = PLACE_PREFIX + place
  return (
    [...root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')].find(
      (heading) => heading.id === id,
    ) ?? null
  )
}

function slug(html: string): string {
  const text = unescapeHtml(html.replace(/<[^>]*>/g, ''))
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-')
}

function uniqueId(base: string): string {
  const count = usedIds.get(base) ?? 0
  usedIds.set(base, count + 1)
  return count ? `${base}-${count}` : base
}

function isRemoteImage(src: string | null): boolean {
  if (!src) return false
  try {
    const url = new URL(src, window.location.href)
    return url.protocol === 'https:' && url.origin !== window.location.origin
  } catch {
    return false
  }
}

const ESCAPES = new Map<string, string>(
  Object.entries({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }),
)

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ESCAPES.get(character) ?? character)
}

const UNESCAPES = new Map<string, string>(
  Object.entries({
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
  }),
)

function unescapeHtml(html: string): string {
  return html.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => UNESCAPES.get(entity) ?? entity)
}
