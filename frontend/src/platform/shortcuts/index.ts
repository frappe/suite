import { useKeyboardShortcut } from 'frappe-ui'
import { computed, onScopeDispose, ref, shallowRef } from 'vue'

import { translate as __ } from '@/platform/translation'

export { useKeySequences, type KeySequenceShortcut, type Letter } from './keySequences'
export { default as ShortcutsDialog } from './ShortcutsDialog.vue'
export { isMacPlatform } from './keycaps'
export { useInteractionWithin } from './interactionWithin'

const openers = shallowRef<readonly (() => void)[]>([])

export function provideAreaShortcuts(open: () => void): void {
  openers.value = [...openers.value, open]
  onScopeDispose(() => {
    openers.value = openers.value.filter((opener) => opener !== open)
  })
}

const hasAreaShortcuts = computed(() => openers.value.length > 0)

export const shellShortcutsOpen = ref(false)

export function openAreaShortcuts(): void {
  const opener = openers.value.at(-1)
  if (opener) {
    opener()
  } else {
    shellShortcutsOpen.value = true
  }
}

export function useShortcutsKey(): void {
  useKeyboardShortcut({
    combo: 'Shift+Slash',
    description: __('View shortcuts'),
    group: 'Suite',
    enabled: () => !hasAreaShortcuts.value,
    preventDefault: false,
    handler: (event) => {
      if (event.defaultPrevented) {
        return
      }

      event.preventDefault()
      openAreaShortcuts()
    },
  })
}
