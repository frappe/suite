<template>
  <!-- Mail's search by date: the phone's date sheet, no later than today, its days put the way
       Mail's search route holds them. -->
  <DateRangeSheet v-model:open="open" :held="heldDates({ after, before })" past-only @pick="pick" />
</template>

<script setup lang="ts">
import { dateRangeQuery, heldDates, singleDayQuery } from '@/apps/mail/utils/phoneSearch'
import type { HeldDates } from '@/platform/phone-search'
import DateRangeSheet from '@/platform/phone-search/DateRangeSheet.vue'

const { after, before } = defineProps<{ after?: string; before?: string }>()
const open = defineModel<boolean>('open', { required: true })
const emit = defineEmits<{ pick: [range: { after?: string; before?: string }] }>()

const pick = (dates: HeldDates) =>
  emit(
    'pick',
    dates.mode === 'between'
      ? dateRangeQuery(dates.from, dates.to)
      : singleDayQuery(dates.mode, dates.single),
  )
</script>
