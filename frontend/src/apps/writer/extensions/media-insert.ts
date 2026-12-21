import { Extension } from '@tiptap/core'
import type { Node } from '@tiptap/pm/model'
import {
  NodeSelection,
  Plugin,
  PluginKey,
  type EditorState,
  type Transaction,
} from '@tiptap/pm/state'
import { ReplaceStep } from '@tiptap/pm/transform'

import { selectEmptyLineAfter } from '@/apps/writer/extensions/empty-line-after'
import { rangesChangedBy } from '@/apps/writer/extensions/ranges'
import { isReceived } from '@/apps/writer/extensions/received-content-guard'
import { tabIdAt } from '@/apps/writer/extensions/tabs'

const MEDIA = new Set(['image', 'video'])

export const MediaInsert = Extension.create({
  name: 'mediaInsert',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('mediaInsert'),
        filterTransaction: (tr) => {
          if (isUploadWriteBack(tr)) tr.setMeta('addToHistory', false)
          return true
        },
        appendTransaction: (transactions, before, state) => {
          const insertEnd = strandedInsertEnd(transactions, before, state)
          if (insertEnd !== null) return selectEmptyLineAfter(state.tr, insertEnd)
          const { selection } = state
          if (!(selection instanceof NodeSelection) || !selection.node.isBlock) return null
          if (!transactions.some((tr) => insertsNode(tr, selection.node))) return null
          return selectEmptyLineAfter(state.tr, selection.to)
        },
      }),
    ]
  },
})

function strandedInsertEnd(
  [edit, ...followUps]: readonly Transaction[],
  before: EditorState,
  state: EditorState,
): number | null {
  if (!isOwnEdit(edit)) return null

  const tab = tabIdAt(before.doc, before.selection.to - 1)
  if (tabIdAt(state.doc, state.selection.to - 1) === tab) return null

  const insert = rangesChangedBy(edit).findLast(
    ([from, to]) => from < to && tabIdAt(edit.doc, to - 1) === tab,
  )
  if (!insert) return null

  return followUps.reduce((end, tr) => tr.mapping.map(end, -1), insert[1])
}

function isUploadWriteBack(tr: Transaction): boolean {
  return (
    tr.docChanged &&
    !isReceived(tr) &&
    tr.steps.every((step, index) => {
      if (!(step instanceof ReplaceStep) || step.slice.content.childCount !== 1) return false
      const before = tr.docs[index].nodeAt(step.from)
      const after = step.slice.content.firstChild
      if (!before || !after || !MEDIA.has(before.type.name)) return false
      const isSameUpload =
        after.type === before.type && after.attrs.uploadId === before.attrs.uploadId
      return (
        before.attrs.loading === true && isSameUpload && step.to === step.from + before.nodeSize
      )
    })
  )
}

function isOwnEdit(tr: Transaction): boolean {
  const isUndo = tr.getMeta('history$') !== undefined
  return tr.docChanged && !isReceived(tr) && !isUndo && !isUploadWriteBack(tr)
}

function insertsNode(tr: Transaction, node: Node): boolean {
  if (!isOwnEdit(tr)) return false
  return tr.steps.some((step) => {
    if (!(step instanceof ReplaceStep)) return false
    let isFound = false
    step.slice.content.descendants((child) => {
      isFound ||= child.eq(node)
      return !isFound
    })
    return isFound
  })
}
