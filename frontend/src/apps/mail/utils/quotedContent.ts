const QUOTE_CLASS =
  /^(?:x_)?(?:gmail_quote|frappe_mail_quote|yahoo_quoted|protonmail_quote|zmail_extra)$/
const CITE_PREFIX_CLASS = /^(?:x_)?moz-cite-prefix$/
const OUTLOOK_MARKER_ID = /^(?:x_)?appendonsend$/
const OUTLOOK_WEB_HEADER_ID = /^(?:x_)?divRplyFwdMsg$/
const QUOTING_CONTAINER_CLASS = /^(?:x_)?(?:gmail_quote|frappe_mail_quote)$/
const FORWARD_LINE = /forwarded message/i

const hasClass = (el: Element, pattern: RegExp) =>
  Array.from(el.classList).some((c) => pattern.test(c))

const wrapTrail = (first: Node) => {
  const wrapper = first.ownerDocument!.createElement('div')
  first.parentNode!.insertBefore(wrapper, first)
  while (wrapper.nextSibling) wrapper.appendChild(wrapper.nextSibling)
  return wrapper
}

const wrapRun = (nodes: Node[]) => {
  const wrapper = nodes[0].ownerDocument!.createElement('div')
  nodes[0].parentNode!.insertBefore(wrapper, nodes[0])
  nodes.forEach((n) => wrapper.appendChild(n))
  return wrapper
}

const outlookTrailStart = (header: Element) => {
  let start: Element = header
  for (let prev = start.previousElementSibling; prev; prev = prev.previousElementSibling) {
    if (prev.tagName !== 'HR' && !OUTLOOK_MARKER_ID.test(prev.id)) break
    start = prev
  }
  return start
}

const attributionBefore = (quote: Element) => {
  const prev = quote.previousElementSibling
  return prev && hasClass(prev, CITE_PREFIX_CLASS) ? prev : null
}

const firstLineNode = (trail: Element) =>
  Array.from(trail.childNodes).find((node) => node.nodeName !== 'BR' && node.textContent?.trim())
const firstLine = (trail: Element) => firstLineNode(trail)?.textContent ?? ''

const BLOCK = /^(?:DIV|P|BLOCKQUOTE|TABLE|UL|OL|PRE|H[1-6])$/
const attributionNodes = (trail: Element): Node[] => {
  const first = firstLineNode(trail)
  if (!first || BLOCK.test(first.nodeName)) return first ? [first] : []
  const run: Node[] = []
  for (let node: Node | null = first; node; node = node.nextSibling) {
    if (node.nodeName === 'BR' || BLOCK.test(node.nodeName)) break
    run.push(node)
  }
  return run
}

const lineBefore = (quote: Element) => {
  let prev = quote.previousElementSibling
  while (prev?.tagName === 'BR') prev = prev.previousElementSibling
  return prev?.textContent ?? ''
}

const isForward = (trail: Element) =>
  FORWARD_LINE.test(firstLine(trail)) ||
  (trail.tagName === 'BLOCKQUOTE' && FORWARD_LINE.test(lineBefore(trail))) ||
  (trail.tagName !== 'BLOCKQUOTE' &&
    hasClass(trail, QUOTING_CONTAINER_CLASS) &&
    !trail.querySelector(':scope > blockquote'))

const textNodes = (root: Node) => {
  // SAFETY: Document is the only native DOM node with no ownerDocument.
  const doc = root.ownerDocument ?? (root as Document)
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest('style, script, title') || !node.textContent?.trim()
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  })
  const nodes: Text[] = []
  while (walker.nextNode()) {
    // SAFETY: SHOW_TEXT restricts this native walker to Text nodes.
    nodes.push(walker.currentNode as Text)
  }
  return nodes
}

export const findQuoteRoots = (root: ParentNode & Node): Element[] => {
  const candidates = new Set<Element>()

  root.querySelectorAll('[class]').forEach((el) => {
    if (hasClass(el, QUOTE_CLASS)) candidates.add(el)
  })

  root.querySelectorAll('[id]').forEach((el) => {
    if (OUTLOOK_WEB_HEADER_ID.test(el.id)) candidates.add(wrapTrail(outlookTrailStart(el)))
  })

  root.querySelectorAll('blockquote[type]').forEach((el) => {
    if (el.getAttribute('type')?.toLowerCase() !== 'cite') return
    const attribution = attributionBefore(el)
    candidates.add(attribution ? wrapRun([attribution, el]) : el)
  })

  const outermost = (within?: Element) =>
    Array.from(candidates).filter((el) => {
      if (el === within || (within && !within.contains(el))) return false
      for (let p = el.parentElement; p && p !== within; p = p.parentElement)
        if (candidates.has(p)) return false
      return true
    })

  const isQuoted = (node: Node, trail: Element) => {
    for (let p = node.parentElement; p && p !== trail; p = p.parentElement)
      if (p.tagName === 'BLOCKQUOTE' || candidates.has(p)) return true
    return false
  }
  const isAnswer = (node: Node, trail: Element) =>
    !isQuoted(node, trail) && !attributionNodes(trail).some((line) => line.contains(node))
  const hasWriterText = (trail: Element) => textNodes(trail).some((node) => isAnswer(node, trail))
  const hasWriterTextAfter = (trail: Element, quote: Element) =>
    textNodes(trail).some(
      (node) =>
        !quote.contains(node) &&
        quote.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING &&
        isAnswer(node, trail),
    )
  const quotesAnswers = (trail: Element) =>
    trail.tagName !== 'BLOCKQUOTE' &&
    hasClass(trail, QUOTE_CLASS) &&
    !!trail.querySelector('blockquote') &&
    hasWriterText(trail)
  const quotedBlocks = (trail: Element) => {
    const blocks = new Set(
      [...candidates, ...Array.from(trail.querySelectorAll('blockquote'))].filter(
        (el) => el !== trail && trail.contains(el),
      ),
    )
    return Array.from(blocks).filter((el) => {
      for (let p = el.parentElement; p && p !== trail; p = p.parentElement)
        if (blocks.has(p)) return false
      return true
    })
  }

  const trailsIn = (trail: Element): Element[] => {
    if (isForward(trail)) return outermost(trail).flatMap(trailsIn)
    if (quotesAnswers(trail))
      return quotedBlocks(trail)
        .filter((block) => !hasWriterTextAfter(trail, block))
        .flatMap(trailsIn)
    return [trail]
  }

  const trails = outermost().flatMap(trailsIn)

  const hidden = (node: Node) => trails.some((trail) => trail.contains(node))
  return textNodes(root).some((node) => !hidden(node)) ? trails : []
}
