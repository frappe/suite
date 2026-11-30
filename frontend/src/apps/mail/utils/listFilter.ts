import { Checkbox } from 'frappe-ui'
import { computed, h, ref } from 'vue'

export interface FilterOption {
  key: string
  label: string
  slots: { prefix: () => ReturnType<typeof h> }
  onClick: (event?: Event) => void
  keepOpen: true
  condition?: () => boolean
}
interface ListFilterOptions {
  onChange: () => void
  starrable?: () => boolean
  screenable?: () => boolean
  drafts?: () => boolean
}

export const useListFilter = ({
  onChange,
  starrable = () => true,
  screenable = () => false,
  drafts = () => false,
}: ListFilterOptions) => {
  const stored = ref<string[]>([])
  const changed = ref(false)

  const FILTERS = [
    { key: 'unread', label: () => __('Unread'), offered: () => !drafts() },
    { key: 'starred', label: () => __('Starred'), offered: () => !drafts() && starrable() },
    { key: 'has_attachments', label: () => __('Has attachments'), offered: () => true },
    { key: 'unscreened', label: () => __('Unknown sender'), offered: screenable },
  ]

  const active = computed(() => FILTERS.filter((f) => f.offered() && stored.value.includes(f.key)))

  const filter = computed(() => active.value.map((f) => f.key).join(',') || null)

  const toggle = (key: string) => {
    stored.value = stored.value.includes(key)
      ? stored.value.filter((k) => k !== key)
      : FILTERS.flatMap((f) => {
          const mappedValue = f.key
          return mappedValue === key || stored.value.includes(mappedValue) ? [mappedValue] : []
        })
    changed.value = true
    onChange()
  }

  const clear = () => {
    if (!stored.value.length) return
    stored.value = []
    changed.value = true
    onChange()
  }

  const reloadFilter = () => {
    stored.value = []
    changed.value = false
  }

  const FILTER_OPTIONS = computed<FilterOption[]>(() =>
    FILTERS.map((f) => {
      const ticked = stored.value.includes(f.key)
      return {
        key: f.key,
        label: f.label(),
        slots: {
          prefix: () => h(Checkbox, { modelValue: ticked, class: 'pointer-events-none' }),
        },
        keepOpen: true as const,
        onClick: (event?: Event) => {
          event?.preventDefault()
          toggle(f.key)
        },
        condition: f.offered,
      }
    }),
  )

  const filterTitle = computed(() => {
    if (!active.value.length) return __('All')
    if (active.value.length > 1)
      return __('{0} +{1}', [active.value[0].label(), String(active.value.length - 1)])
    return active.value[0].label()
  })

  return { filter, changed, reloadFilter, clear, FILTER_OPTIONS, filterTitle }
}
