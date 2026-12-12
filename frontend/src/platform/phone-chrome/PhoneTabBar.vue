<template>
  <Teleport :to="overlayLayer ?? 'body'">
    <div
      v-if="!hidden && !keyboard.up.value"
      ref="bar"
      :class="{ 'invisible translate-y-full': away }"
      data-phone-tab-bar
      :style="transitionName ? { '--phone-bar-transition': transitionName } : undefined"
      class="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-end gap-3 px-3.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] transition-[transform,visibility] duration-200 ease-out"
    >
      <Button
        v-if="action"
        variant="solid"
        class="pointer-events-auto !h-14 !w-14 shrink-0 !rounded-full shadow-xl"
        :aria-label="action.label"
        @click="action.onClick"
      >
        <template #icon>
          <span :class="action.icon" class="size-6" aria-hidden="true" />
        </template>
      </Button>
      <nav
        :aria-label="label"
        class="bg-surface-elevation-2 pointer-events-auto flex h-14 w-full items-center gap-1 rounded-full border p-1.5 shadow-xl"
      >
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          :aria-current="tab.active ? 'page' : undefined"
          class="flex h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full transition active:scale-95"
          :class="tab.active ? 'bg-surface-gray-3 text-ink-gray-8' : 'text-ink-gray-5'"
          @click="tab.open"
        >
          <Avatar
            v-if="tab.avatar"
            :image="tab.avatar.image ?? undefined"
            :label="tab.avatar.label"
            size="sm"
          />
          <span
            v-else-if="typeof tab.icon === 'string'"
            :class="tab.icon"
            class="size-5 shrink-0"
            aria-hidden="true"
          />
          <component :is="tab.icon" v-else class="size-5 shrink-0" aria-hidden="true" />
          <span class="max-w-full truncate px-2 text-[11px] !font-semibold">{{ tab.label }}</span>
        </button>
      </nav>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { Avatar, Button, usePortalTarget } from 'frappe-ui'
import { useTemplateRef, watch, type Component } from 'vue'
import { useRoute } from 'vue-router'

import { useOnScreenKeyboard } from '@/platform/keyboard-insets'
import { liftToastsOver, usePhoneBarsAway } from '@/platform/phone-chrome'

export interface PhoneTab {
  key: string
  label: string
  icon?: string | Component
  avatar?: { image?: string | null; label: string }
  active: boolean
  open: () => unknown
}

defineProps<{
  label: string
  tabs: readonly PhoneTab[]
  action?: { label: string; icon: string; onClick: () => unknown }
  hidden?: boolean
  transitionName?: string
}>()

const overlayLayer = usePortalTarget()
const away = usePhoneBarsAway()
liftToastsOver(useTemplateRef<HTMLElement>('bar'))

const keyboard = useOnScreenKeyboard()
const route = useRoute()
watch(
  () => route.fullPath,
  () => requestAnimationFrame(keyboard.sync),
)
</script>
