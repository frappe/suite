import { computed, watch, type Ref } from 'vue'

import type { DocumentSession } from '@/apps/drive'

const READ = 10
const COMMENT = 20
const EDIT = 40

export interface SlidesAccess {
  readonly readable: Readonly<Ref<boolean>>
  readonly canComment: Readonly<Ref<boolean>>
  readonly writable: Readonly<Ref<boolean>>
}

export interface AccessChanges {
  narrowed?: () => void
  widened?: () => void
}

export function createSlidesAccess(
  session: Pick<DocumentSession, 'state' | 'access'>,
  { narrowed, widened }: AccessChanges,
): SlidesAccess {
  const role = computed(() => session.access.value.role ?? 0)
  const active = computed(() => session.state.value === 'Active')
  const readable = computed(() => session.state.value !== 'Refused' && role.value >= READ)
  const canComment = computed(() => active.value && role.value >= COMMENT)
  const writable = computed(() => active.value && role.value >= EDIT)

  watch(writable, (open) => (open ? widened?.() : narrowed?.()), { flush: 'sync' })

  return {
    readable,
    canComment,
    writable,
  }
}
