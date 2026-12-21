import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'

import { changedRanges, touches } from './ranges'

const TabTrailingNode = Extension.create({
  name: 'tabTrailingNode',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('tabTrailingNode'),
        appendTransaction(transactions, oldState, newState) {
          const { doc, tr, schema } = newState
          const editedRanges = changedRanges(transactions)
          let modified = false

          doc.forEach((node, offset, index) => {
            if (node.type.name === 'tab') {
              const lastChild = node.lastChild
              const endPos = offset + node.nodeSize - 1
              if (lastChild.type !== schema.nodes.paragraph && touches(editedRanges, endPos)) {
                const insertAt = tr.mapping.map(endPos)
                tr.insert(insertAt, schema.nodes.paragraph.create())
                modified = true
              }
            } else {
              const blockEnd = offset + node.nodeSize
              const isLine = node.type === schema.nodes.paragraph
              const tabFollows = doc.maybeChild(index + 1)?.type.name === 'tab'
              if (!isLine && tabFollows && touches(editedRanges, blockEnd)) {
                const insertAt = tr.mapping.map(blockEnd)
                tr.insert(insertAt, schema.nodes.paragraph.create())
                modified = true
              }
            }
          })

          return modified ? tr : null
        },
      }),
    ]
  },
})

export default TabTrailingNode
