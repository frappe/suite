<template>
  <TimeMenu
    v-model:open="open"
    v-model:picking="picking"
    :choices="snoozeChoices"
    :title="changing || current ? __('Change snooze time') : __('Snooze until')"
    :action="__('Snooze')"
    :past-message="__('Choose a time in the future.')"
    :initial-value="current ?? undefined"
    :menu
    @pick="(until: string) => emit('pick', until)"
  >
    <template v-if="$slots.default" #default><slot /></template>
  </TimeMenu>
</template>

<script setup lang="ts">
import TimeMenu from '@/apps/mail/components/TimeMenu.vue'
import { snoozeChoices } from '@/apps/mail/utils/snoozeTimes'

const { menu = true } = defineProps<{
  current?: string | null
  changing?: boolean
  menu?: boolean
}>()

const emit = defineEmits<{ pick: [until: string] }>()
const open = defineModel<boolean>('open', { default: false })
const picking = defineModel<boolean>('picking', { default: false })
</script>
