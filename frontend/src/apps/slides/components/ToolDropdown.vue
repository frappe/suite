<template>
  <Dropdown :options="options" side="top" align="center" :offset="12">
    <template #default="{ open }">
      <div>
        <Tooltip :text="tooltip" :hover-delay="700">
          <div :class="triggerClass(open)">
            <span
              v-if="typeof icon === 'string'"
              class="size-4 text-ink-gray-7"
              :class="icon"
              aria-hidden="true"
            />
            <component :is="icon" v-else class="size-4 stroke-[1.5] text-ink-gray-7" />
            <span class="lucide-chevron-down size-3 text-ink-gray-5" aria-hidden="true" />
          </div>
        </Tooltip>
      </div>
    </template>
  </Dropdown>
</template>

<script setup>
import { Dropdown, Tooltip } from 'frappe-ui'

defineProps({
  tooltip: { type: String, required: true },
  icon: { type: [Object, String], required: true },
  options: { type: Array, required: true },
})

const triggerClass = (open) => [
  'flex cursor-pointer items-center gap-1 rounded-4 py-2 pl-2 pr-1 hover:bg-surface-gray-3',
  { 'bg-surface-gray-3': open },
]
</script>
