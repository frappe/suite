import { computed, reactive, ref, toRefs, watch, type Ref } from 'vue'

import type { DocumentSession } from '@/apps/drive'

const EDIT = 40
const BELOW_EDIT = 30
const REFUSALS = new Set(['PermissionError', 'DriveForbidden', 'DriveNotFound'])

export interface DocumentWrite {
  readonly isPending: boolean
  readonly error: unknown
  run(params: unknown): Promise<unknown>
}

export interface WriteGate {
  readonly role: Readonly<Ref<number>>
  readonly writable: Readonly<Ref<boolean>>
  guard<Key extends string, D extends Record<Key, DocumentWrite>>(
    document: D,
    writes: readonly Key[],
  ): D
}

export function createWriteGate(
  session: Pick<DocumentSession, 'state' | 'access' | 'refreshAccess'>,
  onClose: () => Promise<void> | void,
  onOpen: () => void,
): WriteGate {
  const verdict = ref<number | null>(null)
  const role = computed(() => {
    const granted = session.access.value.role ?? 0
    return verdict.value === null ? granted : Math.min(granted, verdict.value)
  })
  const writable = computed(() => session.state.value === 'Active' && role.value >= EDIT)

  watch(
    writable,
    (open, wasOpen) => {
      if (wasOpen && !open) {
        void Promise.resolve(onClose()).catch((error) => console.error(error))
      }

      if (!wasOpen && open) {
        onOpen()
      }
    },
    { flush: 'sync' },
  )

  function refuse(): void {
    verdict.value = Math.min(verdict.value ?? BELOW_EDIT, BELOW_EDIT)
    void session.refreshAccess().catch(() => {})
  }

  function gated(write: DocumentWrite): DocumentWrite {
    return {
      get isPending() {
        return write.isPending
      },
      get error() {
        return write.error
      },
      async run(params) {
        if (!writable.value) throw new DOMException('Editing access changed', 'AbortError')

        try {
          return await write.run(params)
        } catch (error) {
          if (isRefusal(error)) refuse()
          throw error
        }
      },
    }
  }

  function guard<Key extends string, D extends Record<Key, DocumentWrite>>(
    document: D,
    writes: readonly Key[],
  ): D {
    const replaced: Partial<Record<string, DocumentWrite>> = {}
    for (const key of writes) replaced[key] = gated(document[key])
    // SAFETY: selected keys are constrained to DocumentWrite; gated preserves that public surface and forwards run results. Vue unwraps the refs to all other D fields.
    return reactive({ ...toRefs(document), ...replaced }) as D
  }

  return { role, writable, guard }
}

function isRefusal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const type = 'type' in error ? error.type : undefined
  const status = 'status' in error ? error.status : undefined
  return (typeof type === 'string' && REFUSALS.has(type)) || status === 401 || status === 403
}
