<template>
  <div
    class="text-ink-gray-5 group text-xs-semibold"
    :class="[
      GROUP_HEADER_BOX_CLASS,
      {
        'sm:hover:bg-surface-gray-1': collapsible,
        '!bg-surface-gray-1': selected,
        [CURSOR_BAR_CLASS]: focused,
      },
    ]"
    :data-row-key="`group:${dateKey}`"
    @click="emit('toggle')"
  >
    <div v-if="$slots.lead" class="flex items-center self-stretch" @click.stop>
      <slot name="lead" :label="dateGroupLabel(dateKey)" />
    </div>

    <span class="select-none pt-[2px]">
      {{ dateGroupLabel(dateKey) }}
    </span>

    <button
      v-if="dateKey === RETURNED_GROUP"
      type="button"
      class="ml-auto mr-2 opacity-0 hover:underline focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
      @click.stop="emit('clear')"
    >
      {{ __('Remove all') }}
    </button>
    <component
      :is="collapsed ? ChevronRight : ChevronDown"
      v-if="collapsible"
      class="icon"
      :class="{ 'ml-auto': dateKey !== RETURNED_GROUP }"
    />
  </div>
</template>

<script setup lang="ts">
import { ChevronDown, ChevronRight } from 'lucide-vue-next'

import { CURSOR_BAR_CLASS, GROUP_HEADER_BOX_CLASS } from '@/apps/mail/constants'
import { dateGroupLabel, RETURNED_GROUP } from '@/apps/mail/utils/dateGroups'

defineProps<{
  dateKey: string
  collapsed: boolean
  collapsible: boolean
  focused: boolean
  selected?: boolean
}>()

const emit = defineEmits<{ toggle: []; clear: [] }>()
</script>
