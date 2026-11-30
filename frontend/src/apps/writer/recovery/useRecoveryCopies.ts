import { shallowRef } from 'vue'

import { listCopies, type RecoveryCopy } from './copies'

export function useRecoveryCopies(node?: string) {
  const copies = shallowRef<RecoveryCopy[]>([])

  async function refresh() {
    copies.value = await listCopies(node)
  }

  return { copies, refresh }
}
