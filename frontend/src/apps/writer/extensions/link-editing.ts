import { Extension, getMarkRange, type Editor, type Range } from '@tiptap/core'
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from '@tiptap/pm/state'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    linkEditing: {
      closeLinkEditor: () => ReturnType
    }
  }
}

const linkEditingKey = new PluginKey<boolean>('linkEditing')

export const LINK_POPOVER = 'linkPopover'
export const SELECTION_MENU = 'selectionMenu'

export function isEditingLink(state: EditorState): boolean {
  return linkEditingKey.getState(state) ?? false
}

export function linkRange(state: EditorState): Range | null {
  const { selection, schema } = state
  if (!selection.empty) return { from: selection.from, to: selection.to }
  return getMarkRange(selection.$from, schema.marks.link) ?? null
}

export function editableLinkText(state: EditorState): string | null {
  const { from, to } = linkRange(state) ?? state.selection
  const $from = state.doc.resolve(from)
  if (!$from.parent.isTextblock || !$from.sameParent(state.doc.resolve(to))) return null
  let onlyText = true
  state.doc.nodesBetween(from, to, (node) => {
    if (node.isInline && !node.isText) onlyText = false
  })
  return onlyText ? state.doc.textBetween(from, to) : null
}

export function applyLink(editor: Editor, href: string, text = ''): boolean {
  const { from, to } = editor.state.selection
  const current = editor.state.doc.textBetween(from, to)
  const label = text.trim() ? text : current || href
  const chain = editor.chain().focus()
  const linked =
    label === current
      ? chain.setLink({ href }).setTextSelection(to)
      : chain.command(({ tr }) => {
          const end = from + label.length
          tr.insertText(label, from, to)
          tr.addMark(from, end, editor.schema.marks.link.create({ href }))
          tr.setSelection(TextSelection.create(tr.doc, end))
          return true
        })
  return linked
    .command(({ tr }) => {
      tr.setStoredMarks([])
      tr.setMeta(linkEditingKey, false)
      return true
    })
    .run()
}

export function removeLink(editor: Editor): boolean {
  const { from, to } = editor.state.selection
  return editor
    .chain()
    .focus()
    .extendMarkRange('link')
    .unsetLink()
    .setTextSelection({ from, to })
    .command(({ tr }) => {
      tr.setMeta(linkEditingKey, false)
      return true
    })
    .run()
}

export function normalizeHref(value: string): string | null {
  const href = value.trim()
  if (/^[/#]/.test(href)) return href
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(href)
  const withScheme = hasScheme ? href : `https://${href}`
  let url: URL
  try {
    url = new URL(withScheme)
  } catch {
    return null
  }
  if (['mailto:', 'tel:'].includes(url.protocol)) return withScheme
  if (!['http:', 'https:'].includes(url.protocol)) return null
  return hasScheme || url.hostname === 'localhost' || url.hostname.includes('.') ? withScheme : null
}

export const LinkEditing = Extension.create({
  name: 'linkEditing',

  addCommands() {
    return {
      openLinkEditor:
        () =>
        ({ state, tr, dispatch }) => {
          if (!state.schema.marks.link) return false
          const range = linkRange(state) ?? state.selection
          if (dispatch) {
            tr.setSelection(TextSelection.create(tr.doc, range.from, range.to))
            setEditing(tr, true)
          }
          return true
        },
      closeLinkEditor:
        () =>
        ({ state, tr, dispatch }) => {
          if (!isEditingLink(state)) return false
          if (dispatch) setEditing(tr, false)
          return true
        },
    }
  },

  addProseMirrorPlugins() {
    return [
      new Plugin<boolean>({
        key: linkEditingKey,
        state: {
          init: () => false,
          apply: (tr, editing) => tr.getMeta(linkEditingKey) ?? (tr.selectionSet ? false : editing),
        },
      }),
    ]
  },
})

function setEditing(tr: Transaction, editing: boolean) {
  const { selection, doc } = tr
  const inLink = selection.empty && !!getMarkRange(selection.$from, doc.type.schema.marks.link)
  tr.setMeta(linkEditingKey, editing)
  tr.setMeta(SELECTION_MENU, editing || selection.empty ? 'hide' : 'show')
  tr.setMeta(LINK_POPOVER, editing || inLink ? 'show' : 'hide')
}
