<template>
  <Teleport :to="overlayLayer ?? 'body'">
    <div
      v-if="open"
      ref="shell"
      :class="{ 'invisible translate-y-full': away }"
      class="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-end gap-3 transition-[transform,visibility] duration-200 ease-out px-3.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
    >
      <button
        v-if="!allSelected"
        type="button"
        class="bg-surface-elevation-2 active:bg-surface-gray-2 text-ink-gray-8 pointer-events-auto flex h-10 items-center gap-2 rounded-full border pl-3 pr-4 text-base !font-medium shadow-xl transition active:scale-95"
        @click="emit('toggleAll', true)"
      >
        <span class="lucide-square-check text-ink-gray-7 size-4" aria-hidden="true" />
        {{ __('Select all') }}
      </button>
      <div
        role="toolbar"
        :aria-label="__('Selected mail')"
        class="bg-surface-elevation-2 pointer-events-auto flex h-14 w-full items-center gap-0.5 rounded-full border p-1.5 shadow-xl"
      >
        <button
          type="button"
          :aria-label="__('Clear selection')"
          class="bg-surface-gray-3 active:bg-surface-gray-4 flex h-11 shrink-0 items-center gap-1 rounded-full px-3 transition active:scale-95"
          @click="emit('toggleAll', false)"
        >
          <span class="lucide-x text-ink-gray-7 size-5" aria-hidden="true" />
          <span
            class="text-ink-gray-8 min-w-7 text-center text-base !font-medium tabular-nums"
            aria-live="polite"
          >
            {{ count }}
          </span>
        </button>
        <button
          v-if="buttons.length === 1"
          type="button"
          class="text-ink-gray-8 active:bg-surface-gray-2 ml-auto flex h-11 shrink-0 items-center rounded-full px-4 text-base !font-medium transition active:scale-95"
          @click="buttons[0].onClick"
        >
          {{ buttons[0].label }}
        </button>
        <div v-else class="ml-3 grid min-w-0 flex-1 grid-cols-6 gap-0.5">
          <button
            v-for="(button, i) in buttons"
            :key="button.key"
            type="button"
            :aria-label="button.label"
            class="text-ink-gray-7 active:bg-surface-gray-2 relative flex h-11 min-w-0 items-center justify-center rounded-full transition active:scale-95"
            :style="
              i === 0 ? { gridColumnStart: PHONE_BAR_BUTTONS + 1 - buttons.length } : undefined
            "
            @click="button.onClick"
          >
            <span
              v-if="i === 0"
              class="absolute -left-1.5 top-1/2 h-6 -translate-y-1/2 border-l"
              aria-hidden="true"
            />
            <span :class="button.icon" class="size-5 shrink-0" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  </Teleport>

  <AdaptiveDropdown v-model:open="showMore" :options="moreOptions" />
  <AdaptiveDropdown
    v-model:open="chainedOpen"
    :options="chained?.options ?? []"
    :title="chained?.title"
  />
</template>

<script setup lang="ts">
import { usePortalTarget } from 'frappe-ui'
import { computed, ref, watch, type Component } from 'vue'

import { PHONE_BAR_BUTTONS, phoneBar, type SelectAction } from '@/apps/mail/utils/selectActions'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { liftToastsOver, usePhoneBarsAway } from '@/platform/phone-chrome'

type MenuOption = {
  label: string
  icon?: string | Component
  onClick?: () => void
  drillsIn?: boolean
}
type ExtraOption = {
  label: string
  icon: string | Component
  onClick?: () => void
  options?: MenuOption[]
}

const {
  open,
  actions,
  extraOptions = [],
  count,
  allSelected,
} = defineProps<{
  open: boolean
  actions: SelectAction[]
  extraOptions?: ExtraOption[]
  count: number
  allSelected: boolean
}>()
const emit = defineEmits<{ toggleAll: [selected: boolean] }>()

const overlayLayer = usePortalTarget()
const away = usePhoneBarsAway()
const shell = ref<HTMLElement | null>(null)
liftToastsOver(shell)
const showMore = ref(false)
const chained = ref<{ title: string; options: MenuOption[] } | null>(null)
const chainedOpen = ref(false)
watch(
  () => open,
  (shown) => {
    if (shown) return
    showMore.value = false
    chainedOpen.value = false
  },
)

const visible = computed(() => actions.filter((a) => a.condition()))
const inGroup = (group: SelectAction['group']) => visible.value.filter((a) => a.group === group)
const keeping = computed(() => [...inGroup('later'), ...inGroup('selection')])
const bar = computed(() =>
  phoneBar(inGroup('act'), extraOptions.length > 0 || keeping.value.length > 0),
)
const plain = (a: SelectAction): MenuOption => ({
  label: a.label,
  icon: a.icon,
  onClick: a.onClick,
  drillsIn: !!a.menu,
})
const moreOptions = computed(() => {
  const filing = extraOptions.map((option) => ({
    label: option.label,
    icon: option.icon,
    onClick: option.options
      ? () => {
          chained.value = { title: option.label, options: option.options! }
          chainedOpen.value = true
        }
      : option.onClick,
    drillsIn: !!option.options,
  }))
  return [bar.value.folded.map(plain), filing, keeping.value.map(plain)].flatMap((options) =>
    options.length ? [{ group: '', options }] : [],
  )
})
const buttons = computed(() => [
  ...bar.value.buttons.map((action) => ({
    key: action.label,
    label: action.shortLabel,
    icon: action.icon,
    onClick: action.onClick,
  })),
  ...(moreOptions.value.length
    ? [
        {
          key: 'more',
          label: __('More'),
          icon: 'lucide-ellipsis',
          onClick: () => (showMore.value = true),
        },
      ]
    : []),
])
</script>
