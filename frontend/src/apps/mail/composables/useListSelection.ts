import { computed, onMounted, onUnmounted, ref, watch } from 'vue'

import { useMobileSelection, useScreenSize } from '@/apps/mail/utils/composables'

export const useListSelection = ({
  keys: allKeys,
  groupKeys,
  selectable = () => true,
}: {
  keys: () => string[]
  groupKeys: (dateKey: string) => string[] | undefined
  // A conversation a long action has locked can't be picked, one by one, in a range or all at once.
  selectable?: (key: string) => boolean
}) => {
  const keys = () => allKeys().filter(selectable)
  const selections = ref<string[]>([])
  const lastSelected = ref<string[]>()

  const isShiftPressed = ref(false)
  const trackShift = (e: KeyboardEvent) => (isShiftPressed.value = e.shiftKey)
  const releaseShift = (e: KeyboardEvent) => e.key === 'Shift' && (isShiftPressed.value = false)
  onMounted(() => {
    window.addEventListener('keydown', trackShift)
    window.addEventListener('keyup', releaseShift)
  })
  onUnmounted(() => {
    window.removeEventListener('keydown', trackShift)
    window.removeEventListener('keyup', releaseShift)
  })

  const { isMobile } = useScreenSize()
  const { setMobileSelectionActive } = useMobileSelection()
  const list = Symbol('list')
  const mobileSelectionMode = computed(() => isMobile.value && selections.value.length > 0)
  watch(mobileSelectionMode, (active) => setMobileSelectionActive(active, list))
  onUnmounted(() => setMobileSelectionActive(false, list))

  const isAllSelected = computed(() => !!keys().length && selections.value.length === keys().length)

  const rangeTo = (key: string) => {
    if (!(isShiftPressed.value && lastSelected.value?.length)) return []
    const all = keys()
    const current = all.indexOf(key)
    const first = all.indexOf(lastSelected.value[0])
    const last = all.indexOf(lastSelected.value.at(-1)!)
    const farthest = Math.abs(current - first) > Math.abs(current - last) ? first : last
    const [lower, higher] = [farthest, current].sort((a, b) => a - b)
    return all.slice(lower, higher + 1)
  }

  const toggleSelect = (keys: string[], selected: boolean, isKeyboardSelect = false) => {
    const touched = new Set(
      [...keys, ...(isKeyboardSelect ? [] : rangeTo(keys[0]))].filter(selectable),
    )
    if (selected) selections.value = [...new Set([...selections.value, ...touched])]
    else selections.value = selections.value.filter((key) => !touched.has(key))
    lastSelected.value = keys
    run = undefined
  }

  let run: { anchor: string[]; before: string[] } | undefined
  const moveCursor = (from: string[], to: string[], extend: boolean) => {
    if (!extend || !to.length) return
    if (!from.length) from = to
    if (!run || !selections.value.length)
      run = { anchor: from, before: selections.value.filter((k) => !from.includes(k)) }
    const all = keys()
    const ends = [...run.anchor, ...to].flatMap((key) => {
      const index = all.indexOf(key)
      return index >= 0 ? [index] : []
    })
    const covered = ends.length ? all.slice(Math.min(...ends), Math.max(...ends) + 1) : []
    selections.value = [...new Set([...run.before, ...covered])]
    lastSelected.value = to
  }

  const toggleSelectAll = (selected: boolean) => {
    selections.value = selected ? [...keys()] : []
    lastSelected.value = undefined
    run = undefined
  }

  const resetSelections = () => toggleSelectAll(false)

  const allPicked = (keys: string[] = []) => {
    const pickable = keys.filter(selectable)
    return !!pickable.length && pickable.every((key) => selections.value.includes(key))
  }
  const isGroupSelected = (dateKey: string) => allPicked(groupKeys(dateKey))
  const isStackSelected = (keys: string[]) => allPicked(keys)

  return {
    selections,
    isAllSelected,
    mobileSelectionMode,
    toggleSelect,
    moveCursor,
    toggleSelectAll,
    resetSelections,
    isGroupSelected,
    isStackSelected,
  }
}
