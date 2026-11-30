import { Extension } from '@tiptap/core'

const PIXELS = /^(-?\d+)px$/

export const INDENTED_BLOCKS = ['paragraph', 'heading']

export const DRIVE_HEADING_LINE_HEIGHT = '100%'

function parseIndent(element: HTMLElement) {
  const found = PIXELS.exec(element.style.marginLeft)
  const isDrives = element.style.getPropertyPriority('margin-left') === 'important'
  if (!found || !isDrives || Number(found[1]) === 0) {
    return null
  }

  return Number(found[1])
}

function renderIndent(attrs: Record<string, unknown>) {
  if (attrs.indent === null) {
    return {}
  }

  return { style: `margin-left: ${attrs.indent}px!important;` }
}

function parseLineHeight(element: HTMLElement) {
  const height = element.style.lineHeight
  if (!height || height === DRIVE_HEADING_LINE_HEIGHT) {
    return null
  }

  return height
}

function renderLineHeight(attrs: Record<string, unknown>) {
  if (!attrs.lineHeight) {
    return {}
  }

  return { style: `line-height: ${attrs.lineHeight}` }
}

export const BlockLayout = Extension.create({
  name: 'blockLayout',

  addGlobalAttributes() {
    return [
      {
        types: INDENTED_BLOCKS,
        attributes: {
          indent: { default: null, parseHTML: parseIndent, renderHTML: renderIndent },
        },
      },
      {
        types: ['heading'],
        attributes: {
          lineHeight: { default: null, parseHTML: parseLineHeight, renderHTML: renderLineHeight },
        },
      },
    ]
  },
})
