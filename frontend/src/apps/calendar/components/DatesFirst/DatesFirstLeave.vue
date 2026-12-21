<template>
  <div class="flex min-h-full flex-col gap-4">
    <Teleport defer :to="asideTo ?? 'body'" :disabled="!asideTo || !active">
      <div
        v-if="hasLeave"
        class="flex flex-col text-ink-gray-8"
        :class="touch ? 'gap-3' : brief ? '-mx-4.5 border-t px-4.5 pt-2' : 'gap-3 border-t pt-3'"
      >
        <div
          class="flex items-center gap-3"
          :class="touch ? 'h-9 last:-mb-2' : brief ? 'h-9' : 'h-7'"
        >
          <slot name="date">
            <p v-if="!touch" class="min-w-0 flex-1 truncate text-base font-medium">
              {{ rangeLabel(range) }}
            </p>
          </slot>
          <label
            class="flex items-center text-base text-ink-gray-7"
            :class="touch ? 'h-9 flex-1 gap-3' : 'shrink-0 gap-2'"
          >
            <span :class="{ 'flex-1': touch }">{{ HALF_DAY }}</span>
            <Switch v-model="leave.fields.halfDay" :aria-label="HALF_DAY" />
          </label>
        </div>
        <template v-if="leave.fields.halfDay && range.first !== range.last">
          <div v-if="brief" class="flex h-9 items-center gap-3">
            <span
              class="lucide-calendar-clock size-4 shrink-0 text-ink-gray-5"
              aria-hidden="true"
            />
            <span class="flex-1 truncate text-base text-ink-gray-8">{{ HALF_DAY_ON }}</span>
            <FormSelect
              v-model="halfDayOn"
              variant="ghost"
              :options="dayOptions"
              :aria-label="HALF_DAY_DATE"
              class="-me-[9px] w-auto min-w-0 !text-ink-gray-8"
            />
          </div>
          <div v-else class="flex flex-col gap-1.5">
            <span class="text-xs text-ink-gray-5">{{ HALF_DAY_DATE }}</span>
            <FormSelect v-model="halfDayOn" :options="dayOptions" :aria-label="HALF_DAY_DATE" />
          </div>
        </template>
      </div>
      <ConflictNote
        v-if="hasLeave && !brief"
        :conflicts="conflicts"
        :dated="range.first !== range.last"
      />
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
            class="!h-9 w-full !text-xl !font-medium !text-ink-gray-8"
            :class="brief ? '!px-2' : '!px-3.5'"
          />
          <p
            class="border-x border-transparent text-p-sm"
            :class="[brief ? 'px-2' : 'px-3.5', blocked ? 'text-ink-red-6' : 'text-ink-gray-5']"
            :role="blocked ? 'alert' : undefined"
          >
            {{ balanceLine }}
          </p>
        </div>
      </Teleport>
      <div v-if="brief" class="flex flex-col">
        <div class="flex h-9 items-center gap-3">
          <span class="lucide-user-check size-4 shrink-0 text-ink-gray-5" aria-hidden="true" />
          <span class="flex-1 truncate text-base text-ink-gray-8">{{ APPROVER }}</span>
          <FormSelect
            v-if="approverOptions.length"
            v-model="leave.fields.approver"
            variant="ghost"
            :options="approverOptions"
            :aria-label="APPROVER"
            class="-me-[9px] w-auto min-w-0 max-w-44 !text-ink-gray-8"
          />
          <span v-else class="shrink-0 text-base text-ink-gray-5">{{ NO_APPROVER }}</span>
        </div>
        <div class="flex gap-3">
          <span class="flex h-9 shrink-0 items-center">
            <span class="lucide-message-square-more size-4 text-ink-gray-5" aria-hidden="true" />
          </span>
          <LeaveReasonField
            v-model="leave.fields.reason"
            :required="reasonRequired"
            compact
            mark-required
            autofocus
            class="-mx-2 min-w-0 flex-1"
          />
        </div>
      </div>
      <template v-else>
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
        </SectionCard>
        <SectionCard icon="lucide-message-square-more" :title="REASON" :required="reasonRequired">
          <div class="px-1.5 py-1">
            <LeaveReasonField
              v-model="leave.fields.reason"
              :required="reasonRequired"
              :placeholder="REASON_HINT"
              :autofocus="active && !touch"
            />
          </div>
        </SectionCard>
      </template>
    </template>
    <FormFooter
      :to="footerTo"
      :active
      :touch
      :label="__('Submit for approval')"
      :touch-label="__('Submit')"
      :disabled="!ready"
      :loading="leave.apply.isPending"
      @submit="submit"
    />
  </div>
</template>

<script setup lang="ts">
import { LoadingIndicator, Switch, toast } from 'frappe-ui'
import { computed } from 'vue'

import ConflictNote from '@/apps/calendar/components/ConflictNote.vue'
import FormFooter from '@/apps/calendar/components/DatesFirst/FormFooter.vue'
import FormSelect from '@/apps/calendar/components/DatesFirst/FormSelect.vue'
import LeaveReasonField from '@/apps/calendar/components/DatesFirst/LeaveReasonField.vue'
import SectionCard from '@/apps/calendar/components/SectionCard.vue'
import { useAvailability } from '@/apps/calendar/composables/useAvailability'
import { useFormLeaveApplication } from '@/apps/calendar/composables/useLeaveApplication'
import { userStore } from '@/apps/calendar/stores/user'
import { eventSpan, formSpan } from '@/apps/calendar/utils/availability'
import { FRAPPE_ACCOUNT, FRAPPE_LEAVE } from '@/apps/calendar/utils/calendars'
import dayjs from '@/apps/calendar/utils/dayjs'
import { rangeDates, rangeLabel, type DayRange } from '@/apps/calendar/utils/dayRange'
import { refusalText } from '@/platform/feedback'
import { translate as __ } from '@/platform/translation'

const {
  range,
  site,
  touch = false,
  footerTo = null,
  asideTo = null,
  titleTo = null,
  active = true,
  brief = false,
} = defineProps<{
  range: DayRange
  site: string
  touch?: boolean
  brief?: boolean
  footerTo?: HTMLElement | null
  asideTo?: HTMLElement | null
  titleTo?: HTMLElement | null
  active?: boolean
}>()
const emit = defineEmits<{ saved: [] }>()

const LEAVE_TYPE = __('Leave type')
const HALF_DAY = __('Half day')
const HALF_DAY_DATE = __('Half day date')
const HALF_DAY_ON = __('Half day on')
const APPROVER = __('Leave approver')
const NO_APPROVER = __('None set in HR')
const UNPAID = __('Unpaid, so there is no balance to check')

const leave = useFormLeaveApplication()
const hasLeave = computed(() => !!leave.formData.value?.leave_types.length)
const reasonRequired = computed(() => !!leave.formData.value?.reason_required)
const REASON = __('Reason')
const REASON_HINT = __('Let your approver know why')

const store = userStore()
const { conflicts } = useAvailability({
  span: () => formSpan({ isAllDay: true, startDate: range.first, endDate: range.last }),
  account: () => store.accountId,
  uid: () => undefined,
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
const leaveDays = computed(() => {
  const leaves = conflicts.value.filter(
    (conflict) => conflict.calendars?.[0]?.calendar === `${FRAPPE_ACCOUNT}|${FRAPPE_LEAVE}`,
  )
  return rangeDates(range).filter((day) =>
    leaves.some((held) => {
      const span = eventSpan(held)
      const last = span.end.subtract(1, 'minute').format('YYYY-MM-DD')
      return span.start.format('YYYY-MM-DD') <= day && day <= last
    }),
  )
})
const blocked = computed(
  () =>
    !!overBy.value || leaveDays.value.length > 0 || (leave.counted.value && leave.days.value === 0),
)
const balanceLine = computed(() => {
  const taken = leaveDays.value
  if (taken.length)
    return taken.length === 1
      ? __('You already have leave on {0}', [dayjs(taken[0]).format('ddd D MMM')])
      : __('You already have leave on {0} of these days', [taken.length])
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
const state = computed(() => {
  const error = leave.form.error
  if (error)
    return {
      icon: 'lucide-triangle-alert',
      text: refusalText(error, __('Could not read your leave from {0}.', [site])),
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
    !blocked.value &&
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
    toast.error(refusalText(error, __('Could not send the leave application')))
  }
}
</script>
