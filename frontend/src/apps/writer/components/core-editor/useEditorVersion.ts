import type { Editor } from '@tiptap/core'
import { computed, ref, watch, type Ref } from 'vue'

export function useEditorVersion(editor: Readonly<Ref<Editor | null | undefined>>) {
  const version = ref(0)
  watch(
    editor,
    (instance, _previous, onCleanup) => {
      if (!instance) return
      const bump = () => version.value++
      instance.on('transaction', bump)
      onCleanup(() => instance.off('transaction', bump))
    },
    { immediate: true },
  )
  return version
}

export function useLiveEditorState(editor: Readonly<Ref<Editor | null | undefined>>) {
  const version = useEditorVersion(editor)
  const live = <T>(read: () => T) =>
    computed(() => {
      void version.value
      return read()
    })
  return { version, live }
}
