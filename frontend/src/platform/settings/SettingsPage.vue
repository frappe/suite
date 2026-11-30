<template>
  <template v-if="phonePage">
    <Teleport v-if="$slots.actions" defer to="#app-settings-page-actions">
      <slot name="actions" />
    </Teleport>
    <p v-if="description" class="shrink-0 px-4 pt-4 text-base text-ink-gray-6">{{ description }}</p>
    <div class="px-4 pb-8 pt-4">
      <slot />
    </div>
  </template>
  <template v-else>
    <SettingsHeader :title="title" :description="description">
      <template v-if="$slots.actions" #actions>
        <slot name="actions" />
      </template>
    </SettingsHeader>
    <SettingsBody>
      <div class="pt-6">
        <slot />
      </div>
    </SettingsBody>
  </template>
</template>

<script setup lang="ts">
import { SettingsBody, SettingsHeader } from 'frappe-ui'
import { inject } from 'vue'

defineProps<{ title: string; description?: string }>()
defineSlots<{ default?: () => unknown; actions?: () => unknown }>()

const phonePage = inject('app-settings-mobile-page', false)
</script>
