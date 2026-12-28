import { wholeStyleSheet } from '@/apps/mail/utils/html'

export const EMBED_CLASS = 'frappe_mail_embed'
const SCOPE = `.${EMBED_CLASS}`

const ROOT_CHAIN =
  /^(?:(?::root|html)(?![\w-])\s*>?\s*)*body(?![\w-])|^(?::root|html)(?![\w-])(?:\s*>?\s*(?::root|html)(?![\w-]))*/i

const scopeSelector = (selector: string): string => {
  const trimmed = selector.trim()
  if (!trimmed) return trimmed
  const replaced = trimmed.replace(ROOT_CHAIN, `${SCOPE} `).trim()
  if (replaced === trimmed) return `${SCOPE} ${trimmed}`
  return replaced.replace(new RegExp(`^${SCOPE} (?=[.:#[]|$)`), SCOPE)
}

const splitSelectors = (text: string): string[] => {
  const parts: string[] = []
  let depth = 0
  let quote = ''
  let escaped = false
  let current = ''
  for (const char of text) {
    if (escaped) escaped = false
    else if (char === '\\') escaped = true
    else if (quote) {
      if (char === quote) quote = ''
    } else if (char === '"' || char === "'") quote = char
    else if (char === '(' || char === '[') depth++
    else if (char === ')' || char === ']') depth--
    else if (char === ',' && depth === 0) {
      parts.push(current)
      current = ''
      continue
    }
    current += char
  }
  parts.push(current)
  return parts
}

const STYLE_RULE = 1

const rewriteRules = (rules: CSSRuleList): string =>
  Array.from(rules)
    .map((rule) => {
      if (rule.type === STYLE_RULE) {
        // SAFETY: CSSOM's numeric STYLE_RULE discriminator identifies CSSStyleRule, including environments that omit its global constructor.
        const styleRule = rule as CSSStyleRule
        const scoped = splitSelectors(styleRule.selectorText).map(scopeSelector).join(', ')
        return `${scoped} { ${styleRule.style.cssText} }`
      }
      // SAFETY: native grouping CSSRule variants expose their children as CSSRuleList; leaf rules have no cssRules member and therefore keep this value undefined.
      const inner = (rule as { cssRules?: CSSRuleList }).cssRules
      if (inner) {
        const brace = rule.cssText.indexOf('{')
        if (brace === -1) return ''
        const body = rewriteRules(inner)
        return body ? `${rule.cssText.slice(0, brace).trim()} { ${body} }` : ''
      }
      return ''
    })
    .filter(Boolean)
    .join('\n')

const IMPORT_STATEMENT = /@import\b[^;]*;?/gi

const parseCss = (css: string): CSSRuleList | null => {
  try {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    return sheet.cssRules
  } catch {}

  const probe = document.createElement('style')
  probe.media = 'not all'
  probe.textContent = css.replace(IMPORT_STATEMENT, '')
  document.head.appendChild(probe)
  try {
    return probe.sheet?.cssRules ?? null
  } finally {
    probe.remove()
  }
}

const scopeCss = (css: string): string => {
  const rules = parseCss(css)
  return rules ? rewriteRules(rules) : ''
}

export const containEmailHtml = (html: string): string => {
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html')

    const styles = Array.from(doc.querySelectorAll('style'))
      .map((style) => {
        const css = style.textContent || ''
        style.remove()
        return scopeCss(css)
      })
      .filter(Boolean)
    doc.querySelectorAll('link[rel="stylesheet" i]').forEach((link) => link.remove())

    const container = doc.createElement('div')
    container.className = EMBED_CLASS
    const body = doc.body
    const bodyStyle = body.getAttribute('style')
    if (bodyStyle) container.setAttribute('style', bodyStyle)
    const bgcolor = body.getAttribute('bgcolor')
    if (bgcolor) container.style.backgroundColor = bgcolor

    if (styles.length) container.innerHTML = `<style>${wholeStyleSheet(styles.join('\n'))}</style>`
    container.innerHTML += body.innerHTML

    return container.outerHTML
  } catch {
    return html
  }
}
