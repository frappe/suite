<template>
  <FrappeRailItem
    :label="label"
    :description="description ?? progressDescription ?? unreadDescription"
    :route="to"
    :active="resolvedActive"
    :badge="hasBadgeSlot || unreadDot ? 0 : badge"
    :badge-style="badgeStyle"
    :variant="variant"
    @click="$emit('click', $event)"
    @pointerenter="$emit('preload')"
    @focus="$emit('preload')"
  >
    <span
      class="relative grid place-items-center"
      :class="[ICON_DOT_HOST, icon ? 'size-[22px]' : 'size-4']"
    >
      <component :is="icon" v-if="icon" class="size-[22px]" aria-hidden="true" />
      <slot v-else />
      <AreaProgressDot :progress="progress" :label="label" />
      <span
        v-if="unreadDot"
        data-icon-dot
        aria-hidden="true"
        :data-quiet="badgeQuiet || undefined"
        :class="[ICON_DOT, badgeQuiet ? 'bg-surface-gray-6' : 'bg-surface-red-6']"
      />
      <span v-if="hasBadgeSlot" class="absolute -right-2.5 -top-2.5">
        <slot name="badge" />
      </span>
    </span>
  </FrappeRailItem>
</template>

<script setup lang="ts">
import { SidebarRailItem as FrappeRailItem } from 'frappe-ui'
import { computed, useSlots, type Component } from 'vue'
import { useRoute, type RouteLocationRaw } from 'vue-router'

import { progressDetail, type AreaProgress } from '@/shell/areaProgress'
import AreaProgressDot from '@/shell/AreaProgressDot.vue'
import { ICON_DOT, ICON_DOT_HOST } from '@/shell/iconDot'

const props = withDefaults(
  defineProps<{
    label: string
    description?: string
    icon?: Component
    to?: RouteLocationRaw
    area?: string
    active?: boolean
    badge?: number
    badgeStyle?: 'count' | 'dot'
    badgeQuiet?: boolean
    badgeParts?: readonly { label: string; count: number }[]
    variant?: 'subtle' | 'ghost'
    progress?: AreaProgress | null
    badgeNoun?: string
  }>(),
  {
    active: undefined,
    badge: 0,
    badgeStyle: 'count',
    badgeQuiet: false,
    variant: 'ghost',
    progress: null,
  },
)

defineEmits<{
  click: [event: MouseEvent]
  preload: []
}>()

const route = useRoute()
const slots = useSlots()
const hasBadgeSlot = computed(() => Boolean(slots.badge))
const progressDescription = computed(() => progressDetail(props.progress))
const unreadDot = computed(() => props.badgeStyle === 'dot' && props.badge > 0 && !props.progress)
const counted = (count: number) => `${count} ${props.badgeNoun ?? __('unread')}`
const unreadDescription = computed(() => {
  if (!unreadDot.value) return undefined
  if (props.badgeParts?.length)
    return props.badgeParts.map((part) => `${part.label} · ${part.count}`).join('\n')
  return counted(props.badge)
})
const resolvedActive = computed(
  () =>
    props.active ??
    (props.area ? route.matched.some((record) => record.meta.area === props.area) : false),
)
</script>
