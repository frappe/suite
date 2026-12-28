<template>
  <div class="mb-1 flex items-center justify-between gap-3">
    <h2 :id="id" class="flex items-center gap-2 text-lg font-semibold text-ink-gray-9">
      {{ title }}
      <Badge v-if="count !== undefined" :label="String(count)" theme="gray" class="tabular-nums" />
    </h2>
    <Button variant="ghost" icon-left="lucide-plus" :label="__('Add')" @click="emit('add')" />
  </div>
</template>

<script setup lang="ts">
import { Badge, Button } from 'frappe-ui'

import { translate as __ } from '@/platform/translation'

defineProps<{ id: string; title: string; count?: number }>()
const emit = defineEmits<{ add: [] }>()
</script>
