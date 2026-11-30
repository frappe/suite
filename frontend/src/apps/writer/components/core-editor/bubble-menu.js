import { TextSelection } from '@tiptap/pm/state'

import { isEditingLink } from '@/apps/writer/extensions/link-editing'

export function bubbleMenuShouldShow() {
  return ({ state, from, to }) => {
    if (from === to) return false
    if (!(state.selection instanceof TextSelection)) return false
    if (!state.doc.textBetween(from, to).trim()) return false
    return !isEditingLink(state)
  }
}
