import type { Attribute } from '@tiptap/core'
import { Image } from 'frappe-ui/editor'

export const WriterImage = Image.extend({
  addAttributes() {
    const src: Attribute = {
      default: null,
      parseHTML: (element) => element.getAttribute('src'),
    }
    return { ...this.parent?.(), src }
  },
})
