import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { canJoin } from '@tiptap/pm/transform'

import { changedRanges, touches } from './ranges'

const JOINABLE = new Set(['orderedList', 'bulletList'])

export const JoinAdjacentLists = Extension.create({
  name: 'joinAdjacentLists',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('joinAdjacentLists'),
        appendTransaction(transactions, oldState, newState) {
          if (!transactions.some((tr) => tr.docChanged)) return

          const editedRanges = changedRanges(transactions)

          const boundaries = []
          const collect = (node, pos) => {
            node.forEach((child, offset, index) => {
              if (index === 0) return

              const boundary = pos + 1 + offset
              const sameListType =
                JOINABLE.has(child.type.name) && child.type === node.child(index - 1).type
              if (sameListType && touches(editedRanges, boundary - 1, boundary + 1)) {
                boundaries.push(boundary)
              }
            })
          }
          collect(newState.doc, -1)
          newState.doc.descendants(collect)
          if (!boundaries.length) return

          const tr = newState.tr
          let joined = false
          for (const pos of boundaries) {
            const mapped = tr.mapping.map(pos)
            if (canJoin(tr.doc, mapped)) {
              tr.join(mapped)
              joined = true
            }
          }

          return joined ? tr : undefined
        },
      }),
    ]
  },
})
