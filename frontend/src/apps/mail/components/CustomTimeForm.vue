<template>
  <form class="space-y-3" @submit.prevent="submit">
    <div class="calendar -mx-2">
      <DateCalendar
        :key="todayPresses"
        v-model="date"
        :min="today"
        :today-label="__('Today')"
        @today="todayPresses++"
      />
    </div>
    <TimePicker v-model="time" :label="__('Time')" />
    <div class="min-h-5"><ErrorMessage :message="error" /></div>
    <Button
      type="submit"
      variant="solid"
      class="w-full"
      :size="isMobile ? 'lg' : 'sm'"
      :class="PHONE_ACTION"
      :label="action"
      :disabled="!date"
    />
  </form>
</template>

<script setup lang="ts">
import { Button, ErrorMessage, TimePicker } from 'frappe-ui'
import { DateCalendar } from 'frappe-ui/experimental'
import { ref, watch } from 'vue'

import { useScreenSize } from '@/apps/mail/utils/composables'
import { fromLocalInput, inUserTimeZone, userTimeZone } from '@/apps/mail/utils/datetime'
import dayjs from '@/apps/mail/utils/dayjs'
import { PHONE_ACTION } from '@/platform/phone-width'

const { action, pastMessage, initialValue } = defineProps<{
  action: string
  pastMessage: string
  initialValue?: string
}>()

const emit = defineEmits<{ pick: [value: string] }>()
const { isMobile } = useScreenSize()

const now = dayjs().tz(userTimeZone())
const start = initialValue
  ? inUserTimeZone(initialValue)
  : now.add(1, 'day').hour(9).minute(0).second(0)

const date = ref(start.format('YYYY-MM-DD'))
const time = ref(start.format('HH:mm'))
const today = now.format('YYYY-MM-DD')
const error = ref('')
const todayPresses = ref(0)

const chosen = () =>
  date.value && time.value ? fromLocalInput(`${date.value}T${time.value.slice(0, 5)}`) : ''
const isPast = (value: string) => !!value && dayjs.utc(value).isBefore(dayjs.utc())
watch(date, (day) => {
  error.value = ''
  if (day !== today || !isPast(chosen())) return
  const next = dayjs().tz(userTimeZone()).add(1, 'hour').startOf('hour')
  date.value = next.format('YYYY-MM-DD')
  time.value = next.format('HH:mm')
})
watch(time, () => {
  error.value = isPast(chosen()) ? pastMessage : ''
})

const submit = () => {
  const value = chosen()
  if (!value) return (error.value = __('Please pick a date and time.'))
  if (isPast(value)) return (error.value = pastMessage)
  emit('pick', value)
}
</script>

<style scoped>
.calendar :deep([role='grid'] > :first-child),
.calendar :deep([role='row']) {
  justify-content: space-between;
}

.calendar :deep(.h-52.w-52) {
  width: 100%;
  height: 13.125rem;
}

.calendar :deep(.h-52.w-52 > :first-child) {
  padding-right: 0.375rem;
}
</style>
