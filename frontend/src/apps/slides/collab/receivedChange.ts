import type { Transaction } from '@tiptap/pm/state'
import { ySyncPluginKey } from '@tiptap/y-tiptap'

export function isReceivedChange(transaction: Transaction) {
  return !!transaction.getMeta(ySyncPluginKey)?.isChangeOrigin
}
