import { Node as TiptapNode, type AnyExtension } from '@tiptap/core'
import { TextStyleKit } from '@tiptap/extension-text-style'
import { useFileUpload } from 'frappe-ui'
import { Heading, Image, ImageGroup, ImageViewer, RichTextKit } from 'frappe-ui/editor'

import { randomString } from '@/apps/mail/utils'

const BLOCK =
  /^(ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|DIV|DL|FIGURE|FOOTER|FORM|H[1-6]|HEADER|HR|LI|OL|P|PRE|SECTION|TABLE|UL)$/

const trailingBreak = (line: Element): ChildNode | null => {
  if (Array.from(line.querySelectorAll('*')).some((el) => BLOCK.test(el.nodeName))) return null
  let last = line.lastChild
  while (last) {
    if (last.nodeType === Node.TEXT_NODE && !last.textContent) last = last.previousSibling
    else if (last.nodeName === 'BR') return last
    else if (last.nodeType === Node.ELEMENT_NODE && last.lastChild) last = last.lastChild
    else return null
  }
  return null
}

export const withBlankLines = (html: string) => {
  const template = document.createElement('template')
  template.innerHTML = html
  const lines = Array.from(template.content.querySelectorAll('div')).filter(
    (line) => !line.closest('.frappe_mail_quote, .frappe_mail_fwd'),
  )
  for (const line of lines) {
    if (!line.hasChildNodes()) line.append(document.createElement('br'))
    else trailingBreak(line)?.after(document.createElement('br'))
  }
  return template.innerHTML
}

const asDrawn = (element: HTMLElement) => {
  const line = element.cloneNode(true)
  if (!(line instanceof HTMLElement)) return element
  const lineBreak = trailingBreak(line)
  if (!lineBreak) return element
  lineBreak.remove()
  return line
}

export const CustomParagraphExtension = TiptapNode.create({
  name: 'paragraph',
  priority: 1000,
  group: 'block',
  content: 'inline*',
  parseHTML: () => [
    { tag: 'div', contentElement: asDrawn },
    { tag: 'p', contentElement: asDrawn },
  ],
  renderHTML: ({ HTMLAttributes }) => ['div', HTMLAttributes, 0],
})

export const uploadFunction = async (file: File) =>
  useFileUpload().upload(file, {
    private: true,
    folder: 'Home/Frappe Mail',
    upload_endpoint: '/api/method/suite.mail.api.mail.upload_file',
  })

export const CustomImageExtension = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      'data-cid': {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute('data-cid'),
        renderHTML: (attributes: Record<string, string>) => {
          const src = attributes.src || ''
          if (
            !attributes['data-cid'] &&
            (src.startsWith('/files') || src.startsWith('/private/files'))
          )
            attributes['data-cid'] = randomString(10)
          return { 'data-cid': attributes['data-cid'] }
        },
      },
    }
  },
}).configure({
  HTMLAttributes: { width: '600', style: 'max-width:100%; height:auto' },
  uploadFunction,
})

export const uploadPrivateFile = (file: File) => useFileUpload().upload(file, { private: true })

export const mailEditorKit = ({
  image = Image,
  divParagraphs = true,
}: { image?: AnyExtension; divParagraphs?: boolean } = {}): AnyExtension[] => [
  RichTextKit.configure({
    starterKit: divParagraphs ? { paragraph: false } : {},
    heading: false,
    image: false,
    attachment: false,
    iframe: false,
    mention: false,
    tag: false,
  }),
  Heading,
  image,
  ImageGroup,
  ImageViewer,
  TextStyleKit.configure({ textStyle: false, backgroundColor: false, color: false }),
  ...(divParagraphs ? [CustomParagraphExtension] : []),
]
