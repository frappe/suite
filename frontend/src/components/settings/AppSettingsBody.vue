<template>
  <SettingsTabContent v-bind="$attrs">
    <slot />
  </SettingsTabContent>
</template>

<script setup lang="ts">
import SettingsTabContent from '@/shell/settings/SettingsTabContent.vue'

defineOptions({ inheritAttrs: false })
</script>
