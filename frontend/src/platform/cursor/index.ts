import { readonly, ref, type Ref } from 'vue'

export type CursorMode = 'normal' | 'pointer'

export interface CursorPreference {
  mode: Readonly<Ref<CursorMode>>
  set(mode: CursorMode): void
}

const KEY = 'suite.cursor'

export function createCursorPreference(): CursorPreference {
  const mode = ref<CursorMode>(read())
  const apply = () => document.documentElement.setAttribute('data-cursor', mode.value)

  window.addEventListener('storage', (event) => {
    if (event.key !== KEY) return
    mode.value = normalize(event.newValue)
    apply()
  })

  apply()
  return {
    mode: readonly(mode),
    set(next) {
      mode.value = next
      apply()
      try {
        localStorage.setItem(KEY, next)
      } catch {}
    },
  }
}

let singleton: CursorPreference | null = null

export function useCursor(): CursorPreference {
  singleton ??= createCursorPreference()
  return singleton
}

export function initializeCursor(): void {
  useCursor()
}

function read(): CursorMode {
  try {
    return normalize(localStorage.getItem(KEY))
  } catch {
    return 'normal'
  }
}

function normalize(value: unknown): CursorMode {
  return value === 'pointer' ? 'pointer' : 'normal'
}
