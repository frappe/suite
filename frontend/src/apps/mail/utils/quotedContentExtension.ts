import { Node as TiptapNode } from '@tiptap/core'

import { sanitizeQuote } from '@/apps/mail/utils/sanitizeEmail'

export const QuotedContentExtension = TiptapNode.create({
  name: 'quotedContent',
  group: 'block',
  atom: true,
  addAttributes: () => ({ html: { default: '', rendered: false } }),
  parseHTML: () => [
    {
      tag: 'div.frappe_mail_quote, div.frappe_mail_fwd',
      priority: 60,
      getAttrs: (element) => ({ html: sanitizeQuote(element.outerHTML) }),
    },
  ],
  renderHTML: ({ node }) => {
    const template = document.createElement('template')
    template.innerHTML = node.attrs.html
    const quote = template.content.firstElementChild
    return quote instanceof HTMLElement ? quote : ['div', {}]
  },
  addNodeView:
    () =>
    ({ node, editor, getPos }) => {
      const quote = displayed(node.attrs.html)
      quote.setAttribute('contenteditable', String(editor.isEditable))

      const dom = document.createElement('div')
      dom.setAttribute('contenteditable', 'false')
      dom.append(quote)

      let html = node.attrs.html
      const commit = () => {
        const pos = getPos()
        if (typeof pos !== 'number') return
        html = quote.outerHTML.replace(' contenteditable="true"', '')
        editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, 'html', html))
      }
      quote.addEventListener('input', commit)
      quote.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
        if (!breakOutOfQuote(quote)) return
        event.preventDefault()
        commit()
      })

      return {
        dom,
        update: (updated) => {
          if (updated.type !== node.type) return false
          if (updated.attrs.html !== html) {
            html = updated.attrs.html
            quote.innerHTML = displayed(html).innerHTML
          }
          return true
        },
        stopEvent: (event) => event.target instanceof Node && quote.contains(event.target),
        ignoreMutation: () => true,
      }
    },
})

export const breakOutOfQuote = (root: HTMLElement): boolean => {
  const selection = root.ownerDocument.getSelection()
  if (!selection?.rangeCount || !selection.isCollapsed) return false
  const caret = selection.getRangeAt(0)
  if (!root.contains(caret.startContainer)) return false

  let quote: Element | null = null
  for (let n: Node | null = caret.startContainer; n && n !== root; n = n.parentNode)
    if (n instanceof Element && n.nodeName === 'BLOCKQUOTE') quote = n
  if (!quote) return false

  const rest = root.ownerDocument.createRange()
  rest.setStart(caret.startContainer, caret.startOffset)
  rest.setEndAfter(quote)
  const after = rest.extractContents()

  trimEdge(quote, 'lastChild')
  trimEdge(after, 'firstChild')

  const line = root.ownerDocument.createElement('div')
  line.append(root.ownerDocument.createElement('br'))
  quote.after(line)
  if (holdsContent(after)) line.after(after)
  if (!holdsContent(quote)) quote.remove()

  selection.collapse(line, 0)
  return true
}

const displayed = (html: string) => {
  const template = document.createElement('template')
  template.innerHTML = sanitizeQuote(html)
  const first = template.content.firstElementChild
  return first instanceof HTMLElement ? first : document.createElement('div')
}

const VOID = new Set(['BR', 'IMG', 'HR'])

const trimEdge = (parent: Node, edge: 'firstChild' | 'lastChild') => {
  for (let child = parent[edge]; child; child = parent[edge]) {
    if (child.nodeType === Node.ELEMENT_NODE && !VOID.has(child.nodeName)) trimEdge(child, edge)
    const empty =
      child.nodeType === Node.TEXT_NODE
        ? !child.textContent
        : child.nodeType === Node.ELEMENT_NODE &&
          !VOID.has(child.nodeName) &&
          !child.hasChildNodes()
    if (!empty) return
    parent.removeChild(child)
  }
}

const holdsContent = (node: DocumentFragment | Element) =>
  !!node.textContent?.trim() || !!node.querySelector('img, table')
