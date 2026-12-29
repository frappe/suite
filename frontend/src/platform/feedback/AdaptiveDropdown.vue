<template>
  <Dropdown v-if="!isMobile" v-model:open="open" :options="options" v-bind="$attrs">
    <slot />
  </Dropdown>
  <template v-else>
    <span v-if="$slots.default" class="inline-flex" @click="open = true"><slot /></span>
    <BottomSheet v-model:open="open" :title="title">
      <div class="px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <template v-for="(group, gi) in groups" :key="gi">
          <div v-if="gi && !group.label && rowCount > 2" class="mx-3 my-2 border-t" />
          <div v-if="group.label" class="text-ink-gray-5 px-3 pb-1 pt-3 text-sm">
            {{ group.label }}
          </div>
          <button
            v-for="item in group.items"
            :key="item.label"
            class="active:bg-surface-gray-1 disabled:text-ink-gray-4 flex w-full items-center gap-3 rounded-6 px-3 py-2.5 text-base"
            :class="item.theme === 'red' ? 'text-ink-red-6' : 'text-ink-gray-8'"
            :disabled="item.disabled"
            :role="item.switch ? 'switch' : undefined"
            :aria-checked="item.switch ? !!item.switchValue : undefined"
            @click="run(item)"
          >
            <component :is="item.slots.prefix" v-if="item.slots?.prefix" />
            <component
              :is="iconOf(item.icon)"
              v-else-if="item.icon"
              class="h-[18px] w-[18px] shrink-0"
              :class="item.theme === 'red' ? 'text-ink-red-6' : 'text-ink-gray-6'"
            />
            <span class="flex-1 truncate text-left">{{ sheetLabel(item.label) }}</span>
            <component :is="item.slots.suffix" v-if="item.slots?.suffix" />
            <span
              v-if="item.drillsIn"
              class="lucide-chevron-right text-ink-gray-5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <Switch
              v-if="item.switch"
              :model-value="!!item.switchValue"
              class="pointer-events-none shrink-0"
              tabindex="-1"
              aria-hidden="true"
            />
            <span
              v-if="item.selected"
              class="lucide-check text-ink-gray-6 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
          </button>
        </template>
      </div>
    </BottomSheet>
  </template>
</template>

<script setup lang="ts">
import { BottomSheet, Switch } from 'frappe-ui'
import { computed, h, isVNode, type Component, type VNode } from 'vue'

import { useScreenSize } from '@/composables/useScreenSize'
import { Dropdown } from '@/platform/feedback'
import { NamedIcon } from '@/platform/named-icon'
import { stripShortcutHint } from '@/utils/actionLabel'

interface BaseItem {
  label: string
  icon?: string | Component | VNode
  condition?: () => boolean
  selected?: boolean
  theme?: 'gray' | 'red'
  disabled?: boolean
  slots?: { prefix?: () => VNode | null; suffix?: () => VNode | null }
  keepOpen?: boolean
  drillsIn?: boolean
}

type OptionItem = BaseItem &
  (
    | { switch?: never; switchValue?: never; onClick?: (event?: Event) => void }
    | { switch: true; switchValue?: boolean; onClick?: (on: boolean) => void }
  )

type Options = (OptionItem | { group: string; hideLabel?: boolean; options: OptionItem[] })[]

defineOptions({ inheritAttrs: false })

const { options, title } = defineProps<{
  options: Options
  title?: string
}>()

const { isMobile } = useScreenSize()
const open = defineModel<boolean>('open', { default: false })

const visible = (items: OptionItem[]) =>
  items.filter((item) => (item.condition ? item.condition() : true))

const groups = computed(() => {
  const flat: OptionItem[] = []
  const grouped: { label: string; items: OptionItem[] }[] = []
  for (const entry of options ?? []) {
    if (entry && 'options' in entry) {
      const items = visible(entry.options ?? [])
      if (items.length) grouped.push({ label: entry.hideLabel ? '' : entry.group, items })
    } else if (entry) {
      flat.push(entry)
    }
  }
  const flatVisible = visible(flat)
  return [...(flatVisible.length ? [{ label: '', items: flatVisible }] : []), ...grouped]
})
const rowCount = computed(() =>
  groups.value.reduce((count, group) => count + group.items.length, 0),
)

const iconOf = (icon: OptionItem['icon']) => {
  if (typeof icon === 'string' && icon.startsWith('lucide-'))
    return h('span', { class: icon, 'aria-hidden': 'true' })
  if (typeof icon === 'string') return h(NamedIcon, { name: icon })
  if (isVNode(icon)) return () => icon
  return icon
}

const run = (item: OptionItem) => {
  if (item.switch) return item.onClick?.(!item.switchValue)
  if (!item.keepOpen) open.value = false
  return item.onClick?.()
}

const sheetLabel = stripShortcutHint
</script>
