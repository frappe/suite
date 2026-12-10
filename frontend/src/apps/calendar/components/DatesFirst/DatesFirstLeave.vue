<template>
  <div class="flex flex-col gap-4">
    <Teleport defer :to="asideTo ?? 'body'" :disabled="!asideTo || !active">
      <div v-if="leave.form.data?.leave_types.length" class="flex flex-col border-t pt-3">
        <div class="flex h-9 items-center gap-3">
          <span class="lucide-clock-4 size-4 shrink-0 text-ink-gray-5" aria-hidden="true" />
          <span class="flex-1 text-base text-ink-gray-7">{{ __('Half day') }}</span>
          <Switch v-model="leave.fields.halfDay" :aria-label="__('Half day')" />
        </div>
        <div
          v-if="leave.fields.halfDay && countsSeveralDays"
          class="flex h-9 items-center gap-3 pl-7"
        >
          <span class="flex-1 text-base text-ink-gray-7">{{ __('On') }}</span>
          <Select
            v-model="halfDayOn"
            variant="ghost"
            :options="dayOptions"
            :aria-label="__('Half day on')"
            class="-me-2 w-auto"
          />
        </div>
        <p class="mt-3 rounded-5 bg-surface-gray-1 px-3 py-2.5 text-p-sm text-ink-gray-7">
          {{ summary }}
        </p>
      </div>
    </Teleport>
    <p v-if="leave.form.error" class="text-p-sm text-ink-red-4">
      {{ refusal(leave.form.error) || __('Could not read your leave from {0}.', [site]) }}
    </p>
    <p v-else-if="!leave.form.data" class="text-p-sm text-ink-gray-5">
      {{ __('Reading your leave from {0}…', [site]) }}
    </p>
    <p v-else-if="!leave.form.data.leave_types.length" class="text-p-sm text-ink-gray-5">
      {{ __('You hold no leave you can apply for on these days.') }}
    </p>
    <template v-else>
      <div class="space-y-1.5">
        <FormControl
          v-model="leave.fields.leaveType"
          type="select"
          :label="__('Leave type')"
          :options="typeOptions"
        />
        <p class="text-p-sm" :class="overBy ? 'text-ink-red-5' : 'text-ink-gray-6'">
          {{ balanceText }}
        </p>
      </div>
      <FormControl
        v-model="leave.fields.reason"
        type="textarea"
        :label="__('Reason')"
        :rows="3"
        :placeholder="__('Optional. Your approver sees it.')"
      />
      <div class="space-y-1.5">
        <p class="text-xs text-ink-gray-5">{{ __('Leave approver') }}</p>
        <div class="flex items-center gap-2.5">
          <Avatar :label="approver?.full_name ?? __('HR')" size="md" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-base text-ink-gray-8">
              {{ approver?.full_name ?? __('None set in HR') }}
            </p>
            <p class="truncate text-sm text-ink-gray-5">{{ __('Set in {0}', [site]) }}</p>
          </div>
          <span class="lucide-lock size-3.5 shrink-0 text-ink-gray-4" aria-hidden="true" />
        </div>
      </div>
      <p class="flex items-start gap-2 text-p-sm text-ink-gray-6">
        <span class="lucide-send mt-0.5 size-3.5 shrink-0 text-ink-gray-5" aria-hidden="true" />
        <span class="min-w-0">
          {{
            approver
              ? __('Goes to {0} as Open. Once approved, it shows on your calendar as leave.', [
                  approver.full_name,
                ])
              : __('Goes to HR as Open. Once approved, it shows on your calendar as leave.')
          }}
        </span>
      </p>
    </template>
    <Teleport defer :to="footerTo ?? 'body'" :disabled="!footerTo || !active">
      <Button
        v-if="touch"
        variant="solid"
        size="md"
        :label="__('Submit')"
        :disabled="!ready"
        :loading="leave.apply.isPending"
        class="w-full"
        @click="submit"
      />
      <div v-else class="ml-auto flex gap-2">
        <Button variant="outline" :label="__('Cancel')" @click="emit('cancel')" />
        <Button
          variant="solid"
          :label="__('Submit for approval')"
          :disabled="!ready"
          :loading="leave.apply.isPending"
          class="min-w-16"
          @click="submit"
        />
      </div>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { Avatar, Button, FormControl, Select, Switch, toast } from 'frappe-ui'
import { computed } from 'vue'

import { useFormLeaveApplication } from '@/apps/calendar/composables/useLeaveApplication'
import dayjs from '@/apps/calendar/utils/dayjs'
import { rangeDates, type DayRange } from '@/apps/calendar/utils/dayRange'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

const {
  range,
  site,
  touch = false,
  footerTo = null,
  asideTo = null,
  active = true,
} = defineProps<{
  range: DayRange
  site: string
  touch?: boolean
  footerTo?: HTMLElement | null
  asideTo?: HTMLElement | null
  active?: boolean
}>()
const emit = defineEmits<{ saved: []; cancel: [] }>()

const leave = useFormLeaveApplication()

const formatDays = (days: number) => (Number.isInteger(days) ? String(days) : days.toFixed(1))

const typeOptions = computed(() =>
  (leave.form.data?.leave_types ?? []).map((type) => ({ label: type.name, value: type.name })),
)
const daysWord = (days: number) => (days === 1 ? __('1 day') : __('{0} days', [formatDays(days)]))
const overBy = computed(() => {
  const left = leave.balanceLeft.value
  return left !== null && left < 0 ? -left : 0
})
const balanceText = computed(() => {
  const balance = leave.form.data?.leave_types.find(
    (type) => type.name === leave.fields.leaveType,
  )?.balance
  if (balance === null || balance === undefined)
    return __('Unpaid, so there is no balance to check')
  if (overBy.value)
    return __('{0} more than the {1} you have left', [daysWord(overBy.value), formatDays(balance)])
  const after = leave.balanceLeft.value
  return after === null
    ? __('{0} days left', [formatDays(balance)])
    : __('{0} days left · {1} after this', [formatDays(balance), formatDays(after)])
})
const dayOptions = computed(() =>
  rangeDates(range).map((day) => ({ label: dayjs(day).format('ddd D MMM'), value: day })),
)
const halfDayOn = computed({
  get: () => leave.halfDayDate.value,
  set: (day: string) => (leave.fields.halfDayDate = day),
})
const countsSeveralDays = computed(() => (leave.days.value ?? 0) > 1)
const summary = computed(() => {
  const days = leave.days.value
  if (days === null) return __('Counting days…')
  const parts = [daysWord(days)]
  const holidays = leave.holidaysNotCounted.value
  if (holidays)
    parts.push(
      holidays === 1
        ? __('1 holiday or weekly off not counted')
        : __('{0} holidays and weekly offs not counted', [formatDays(holidays)]),
    )
  const back = leave.backOn.value
  if (back) parts.push(__('back {0}', [back.format('ddd D MMM')]))
  return parts.join(' · ')
})
const approver = computed(() => leave.form.data?.approver ?? null)

const ready = computed(
  () => !!leave.fields.leaveType && (leave.days.value ?? 0) > 0 && !leave.apply.isPending,
)

const refusal = (error: Error) =>
  error instanceof TransportError && error.type !== 'NetworkError' ? error.message : ''

async function submit() {
  if (!ready.value) return
  try {
    const applied = await leave.submit()
    toast.success(
      approver.value
        ? __('Sent to {0} for approval', [approver.value.full_name])
        : __('Leave application sent'),
      { action: { label: __('Open'), onClick: () => window.open(applied.url, '_blank') } },
    )
    emit('saved')
  } catch (error) {
    toast.error(
      (error instanceof Error && refusal(error)) || __('Could not send the leave application'),
    )
  }
}
</script>
