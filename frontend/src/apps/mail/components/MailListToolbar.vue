<template>
  <DefineSelector>
    <Dropdown :options="filterOptions">
      <button
        class="text-ink-gray-8 hover:bg-surface-gray-2 data-[state=open]:bg-surface-gray-2 -ml-2 flex min-w-0 items-center gap-1 rounded-4 px-2 py-1"
      >
        <span class="lucide-list-filter text-ink-gray-6 icon shrink-0" aria-hidden="true" />
        <span class="truncate">{{ title }}</span>
        <span class="lucide-chevron-down text-ink-gray-5 icon shrink-0" aria-hidden="true" />
      </button>
    </Dropdown>
  </DefineSelector>
  <div v-if="isMobile" class="overflow-x-auto px-4 pb-3 pt-1 [scrollbar-width:none]">
    <slot name="filter" />
  </div>

  <div v-else class="relative flex items-center border-b px-3.5 py-2.5 sm:px-5">
    <slot name="lead" />

    <div v-if="$slots.filter" ref="area" class="flex min-w-0 flex-1 items-center">
      <div v-if="chipsFit" ref="chips" class="-my-1 flex w-max shrink-0 items-center py-1">
        <slot name="filter" />
      </div>
      <ReuseSelector v-else />
    </div>
    <template v-else>
      <ReuseSelector v-if="showFilter" />
      <Tooltip v-else :text="title" :disabled="!titleCut">
        <p ref="titleText" class="min-w-0 truncate">{{ title }}</p>
      </Tooltip>
    </template>

    <div class="-mr-1.5 ml-auto flex shrink-0 items-center space-x-2 pl-2">
      <template v-if="showActions">
        <Button
          variant="ghost"
          :tooltip="__('Refresh')"
          :aria-label="__('Refresh')"
          :disabled="fetching"
          @click="emit('refresh')"
        >
          <template #icon>
            <span class="lucide-refresh-cw icon" aria-hidden="true" />
          </template>
        </Button>
      </template>
      <Divider v-if="showActions && renders($slots.actions?.())" v-bind="GROUP_LINE" />
      <slot name="actions" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { createReusableTemplate, useResizeObserver } from '@vueuse/core'
import { Button, Divider, Dropdown, Tooltip } from 'frappe-ui'
import { Comment, computed, Fragment, ref, watch, type VNode } from 'vue'

import { useScreenSize } from '@/apps/mail/utils/composables'
import type { FilterOption } from '@/apps/mail/utils/listFilter'
import { GROUP_LINE } from '@/apps/mail/utils/toolbarGroups'

const {
  title,
  filterOptions,
  showFilter = true,
  showActions = true,
  fetching = false,
} = defineProps<{
  title: string
  filterOptions: FilterOption[]
  showFilter?: boolean
  showActions?: boolean
  fetching?: boolean
}>()

const emit = defineEmits<{ refresh: [] }>()

const renders = (nodes: VNode[] = []): boolean =>
  nodes.some((node) =>
    node.type === Comment
      ? false
      : node.type === Fragment
        ? // SAFETY: a Fragment's children are always an array of vnodes.
          renders(node.children as VNode[])
        : true,
  )

const [DefineSelector, ReuseSelector] = createReusableTemplate()

const { isMobile } = useScreenSize()
const area = ref<HTMLElement>()
const chips = ref<HTMLElement>()
const areaWidth = ref(0)
const chipsWidth = ref(0)
useResizeObserver(area, ([entry]) => (areaWidth.value = entry.contentRect.width))
useResizeObserver(chips, () => (chipsWidth.value = chips.value?.scrollWidth ?? 0))
const chipsFit = computed(() => !chipsWidth.value || chipsWidth.value <= areaWidth.value)

const titleText = ref<HTMLElement>()
const titleCut = ref(false)
const measureTitle = () => {
  const el = titleText.value
  titleCut.value = !!el && el.scrollWidth > el.clientWidth
}
useResizeObserver(titleText, measureTitle)
watch(() => title, measureTitle, { flush: 'post' })
</script>
