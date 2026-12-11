<template>
  <div class="flex min-h-full flex-col gap-4">
    <Teleport defer :to="asideTo ?? 'body'" :disabled="!asideTo || !active">
      <div
        v-if="hasLeave"
        class="flex flex-col gap-3 text-ink-gray-8"
        :class="{ 'border-t pt-3': !touch }"
      >
        <div class="flex items-center gap-3" :class="touch ? 'h-9 last:-mb-2' : 'h-7'">
          <p v-if="!touch" class="min-w-0 flex-1 truncate text-base font-medium">
            {{ rangeLabel(range) }}
          </p>
          <label
            class="flex items-center text-base text-ink-gray-7"
            :class="touch ? 'h-9 flex-1 gap-3' : 'shrink-0 gap-2'"
          >
            <span :class="{ 'flex-1': touch }">{{ HALF_DAY }}</span>
            <Switch v-model="leave.fields.halfDay" :aria-label="HALF_DAY" />
          </label>
        </div>
        <div
          v-if="leave.fields.halfDay && range.first !== range.last"
          class="flex flex-col gap-1.5"
        >
          <span class="text-xs text-ink-gray-5">{{ HALF_DAY_DATE }}</span>
          <FormSelect v-model="halfDayOn" :options="dayOptions" :aria-label="HALF_DAY_DATE" />
        </div>
      </div>
      <ConflictNote v-if="hasLeave" :conflicts="conflicts" :dated="range.first !== range.last" />
    </Teleport>
    <div
      v-if="!hasLeave"
      class="flex flex-1 flex-col items-center justify-center gap-3 py-8 text-center"
      :role="leave.form.error ? 'alert' : 'status'"
    >
      <span class="flex size-10 items-center justify-center rounded-full bg-surface-gray-2">
        <LoadingIndicator v-if="state.icon === 'loading'" class="size-5 text-ink-gray-5" />
        <span v-else :class="[state.icon, 'size-5 text-ink-gray-5']" aria-hidden="true" />
      </span>
      <p
        class="max-w-64 text-p-sm"
        :class="leave.form.error ? 'text-ink-red-6' : 'text-ink-gray-5'"
      >
        {{ state.text }}
      </p>
    </div>
    <template v-else>
      <Teleport defer :to="titleTo ?? 'body'" :disabled="!titleTo || !active">
        <div class="flex flex-col">
          <FormSelect
            v-model="leave.fields.leaveType"
            :aria-label="LEAVE_TYPE"
            :options="typeOptions"
            variant="ghost"
            class="!h-9 w-full !px-3.5 !text-xl !font-medium !text-ink-gray-8"
          />
          <p
            class="border-x border-transparent px-3.5 text-p-sm"
            :class="overBy ? 'text-ink-red-6' : 'text-ink-gray-5'"
            :role="overBy ? 'alert' : undefined"
          >
            {{ balanceLine }}
          </p>
        </div>
      </Teleport>
      <SectionCard icon="lucide-user-check" :title="APPROVER">
        <template #actions>
          <div v-if="approverOptions.length" class="-me-[9px] flex min-w-0 shrink items-center">
            <FormSelect
              v-model="leave.fields.approver"
              variant="ghost"
              :options="approverOptions"
              :aria-label="APPROVER"
              class="w-auto min-w-0 max-w-44 !text-ink-gray-8"
            />
          </div>
          <span v-else class="text-base text-ink-gray-5">{{ NO_APPROVER }}</span>
        </template>
        <div class="px-1.5 py-1">
          <Textarea
            v-model="leave.fields.reason"
            variant="ghost"
            :aria-label="REASON"
            :placeholder="leave.formData.value?.reason_required ? REASON_NEEDED : REASON_HINT"
            :rows="3"
          />
        </div>
      </SectionCard>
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
import { Button, LoadingIndicator, Switch, Textarea, toast } from 'frappe-ui'
import { computed } from 'vue'

import ConflictNote from '@/apps/calendar/components/ConflictNote.vue'
import FormSelect from '@/apps/calendar/components/DatesFirst/FormSelect.vue'
import SectionCard from '@/apps/calendar/components/DatesFirst/SectionCard.vue'
import { useAvailability } from '@/apps/calendar/composables/useAvailability'
import { useFormLeaveApplication } from '@/apps/calendar/composables/useLeaveApplication'
import { userStore } from '@/apps/calendar/stores/user'
import { formSpan } from '@/apps/calendar/utils/availability'
import dayjs from '@/apps/calendar/utils/dayjs'
import { rangeDates, rangeLabel, type DayRange } from '@/apps/calendar/utils/dayRange'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

const {
  range,
  site,
  touch = false,
  footerTo = null,
  asideTo = null,
  titleTo = null,
  active = true,
} = defineProps<{
  range: DayRange
  site: string
  touch?: boolean
  footerTo?: HTMLElement | null
  asideTo?: HTMLElement | null
  titleTo?: HTMLElement | null
  active?: boolean
}>()
const emit = defineEmits<{ saved: [] }>()

const LEAVE_TYPE = __('Leave type')
const HALF_DAY = __('Half day')
const HALF_DAY_DATE = __('Half day date')
const REASON = __('Reason')
const APPROVER = __('Leave approver')
const NO_APPROVER = __('None set in HR')
const REASON_HINT = __('Add a reason for your approver')
const REASON_NEEDED = __('Add a reason for your approver (required)')
const UNPAID = __('Unpaid, so there is no balance to check')

const leave = useFormLeaveApplication()
const hasLeave = computed(() => !!leave.formData.value?.leave_types.length)

const store = userStore()
const { conflicts } = useAvailability({
  span: () => formSpan({ isAllDay: true, startDate: range.first, endDate: range.last }),
  account: () => store.accountId,
  uid: () => undefined,
  calendars: () => store.calendars.data,
  ownEmails: () =>
    [...(store.identities.data ?? []), ...(store.participantIdentities.data ?? [])].map(
      (identity) => identity.email,
    ),
})

const formatDays = (days: number) => (Number.isInteger(days) ? String(days) : days.toFixed(1))

const typeOptions = computed(() =>
  (leave.formData.value?.leave_types ?? []).map((type) => ({ label: type.name, value: type.name })),
)
const daysWord = (days: number) => (days === 1 ? __('1 day') : __('{0} days', [formatDays(days)]))
const overBy = computed(() => {
  const left = leave.balanceLeft.value
  return left !== null && left < 0 ? -left : 0
})
const dayOptions = computed(() =>
  rangeDates(range).map((day) => ({ label: dayjs(day).format('ddd D MMM'), value: day })),
)
const halfDayOn = computed({
  get: () => leave.halfDayDate.value,
  set: (day: string) => (leave.fields.halfDayDate = day),
})
const approverOptions = computed(() =>
  (leave.formData.value?.approvers ?? []).map((approver) => ({
    label: approver.full_name,
    value: approver.email,
  })),
)
const pickedApprover = computed(
  () =>
    leave.formData.value?.approvers.find((approver) => approver.email === leave.fields.approver) ??
    null,
)
const balanceLine = computed(() => {
  if (leave.counted.value && leave.days.value === 0)
    return range.first === range.last
      ? __("You're already off on {0}, so there's no leave to take", [
          dayjs(range.first).format('ddd D MMM'),
        ])
      : __("You're already off on all these days, so there's no leave to take")
  const held = leave.formData.value?.leave_types.find(
    (type) => type.name === leave.fields.leaveType,
  )?.balance
  if (held === null || held === undefined) return UNPAID
  const after = leave.balanceLeft.value
  if (after === null) return __('{0} left', [daysWord(held)])
  return after < 0
    ? __('Only {0} left · this takes {1}', [daysWord(held), formatDays(held - after)])
    : __('{0} left · {1} after this', [daysWord(held), formatDays(after)])
})
const refusal = (error: Error) =>
  error instanceof TransportError && error.type !== 'NetworkError' ? error.message : ''
const state = computed(() => {
  const error = leave.form.error
  if (error)
    return {
      icon: 'lucide-triangle-alert',
      text: refusal(error) || __('Could not read your leave from {0}.', [site]),
    }
  if (!leave.formData.value)
    return { icon: 'loading', text: __('Reading your leave from {0}…', [site]) }
  return {
    icon: 'lucide-tree-palm',
    text: __('You hold no leave you can apply for on these days.'),
  }
})

const ready = computed(
  () =>
    !!leave.fields.leaveType &&
    leave.counted.value &&
    (leave.days.value ?? 0) > 0 &&
    !overBy.value &&
    (!leave.formData.value?.reason_required || !!leave.fields.reason.trim()) &&
    !leave.apply.isPending,
)

async function submit() {
  if (!ready.value) return
  try {
    const applied = await leave.submit()
    toast.success(
      pickedApprover.value
        ? __('Sent to {0} for approval', [pickedApprover.value.full_name])
        : __('Leave application sent'),
      {
        action: {
          label: __('Open'),
          onClick: () => window.open(applied.url, '_blank', 'noopener'),
        },
      },
    )
    emit('saved')
  } catch (error) {
    toast.error(
      (error instanceof Error && refusal(error)) || __('Could not send the leave application'),
    )
  }
}
</script>
