<script setup lang="ts">
import { Tooltip } from 'frappe-ui'

defineOptions({ inheritAttrs: false })
defineProps<{ text: string; details: readonly string[] }>()
</script>

<template>
  <Tooltip :disabled="!details.length">
    <span v-bind="$attrs">{{ text }}</span>
    <template #content>
      <p v-for="line in details" :key="line">{{ line }}</p>
    </template>
  </Tooltip>
</template>
