<template>
  <div class="flex min-h-full flex-col gap-4">
    <Teleport defer :to="asideTo ?? 'body'" :disabled="!asideTo || !active">
      <!-- Laid out as the event's days and All day switch are, so the tabs change in place. -->
      <div v-if="hasLeave" class="flex flex-col gap-3 border-t pt-3 text-ink-gray-8">
        <div class="flex h-7 items-center gap-3">
          <p class="min-w-0 flex-1 truncate text-base font-medium">{{ rangeLabel(range) }}</p>
          <label class="flex shrink-0 items-center gap-2 text-base text-ink-gray-7">
            {{ HALF_DAY }}
            <Switch v-model="leave.fields.halfDay" :aria-label="HALF_DAY" />
          </label>
        </div>
        <!-- Labelled as the event's Starts and Ends are: a bare date would not say what it is. One
             picked day needs no asking. -->
        <div
          v-if="leave.fields.halfDay && range.first !== range.last"
          class="flex flex-col gap-1.5"
        >
          <span class="text-xs text-ink-gray-5">{{ HALF_DAY_DATE }}</span>
          <Select v-model="halfDayOn" :options="dayOptions" :aria-label="HALF_DAY_DATE" />
        </div>
      </div>
      <ConflictNote v-if="hasLeave" :conflicts="conflicts" :dated="range.first !== range.last" />
    </Teleport>
    <!-- Nothing to fill in yet: what ERPNext said, in the room the form would take. -->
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
      <!-- One card, headed by the leave type. TEMPORARY: three takes on what sits under the
           header, flipped from the footer's switch, until one is picked. -->
      <!-- Rows: the balance and the approver as label and value rows, then the reason. -->
      <SectionCard v-if="variant === 'rows'" icon="lucide-tree-palm" :title="LEAVE_TYPE">
        <template #actions>
          <Select
            v-model="leave.fields.leaveType"
            variant="ghost"
            :options="typeOptions"
            :aria-label="LEAVE_TYPE"
            class="-me-[9px] w-auto min-w-0 max-w-56 [&_.grid]:grid-cols-[minmax(0,1fr)]"
          />
        </template>
        <dl class="flex flex-col px-3.5 py-1.5">
          <div class="flex h-9 items-center gap-3" :role="overBy ? 'alert' : undefined">
            <dt class="flex-1 text-base text-ink-gray-7">{{ BALANCE }}</dt>
            <dd class="text-base" :class="overBy ? 'text-ink-red-6' : 'text-ink-gray-8'">
              {{ balanceLine }}
            </dd>
          </div>
          <div class="flex h-9 items-center gap-3">
            <dt class="flex-1 text-base text-ink-gray-7">{{ APPROVER }}</dt>
            <dd class="flex min-w-0 items-center">
              <Select
                v-if="approverOptions.length"
                v-model="leave.fields.approver"
                variant="ghost"
                :options="approverOptions"
                :aria-label="APPROVER"
                class="-me-[9px] w-auto min-w-0 max-w-56 [&_.grid]:grid-cols-[minmax(0,1fr)]"
              />
              <span v-else class="text-base text-ink-gray-5">{{ NO_APPROVER }}</span>
            </dd>
          </div>
        </dl>
        <div class="border-t">
          <Textarea
            v-model="leave.fields.reason"
            variant="ghost"
            :aria-label="REASON"
            :placeholder="REASON_HINT"
            :rows="3"
            class="px-1.5 py-1"
          />
        </div>
      </SectionCard>

      <!-- Note: the balance as one quiet line under the header, the reason, and the approver as
           the card's tinted foot. -->
      <SectionCard v-else-if="variant === 'note'" icon="lucide-tree-palm" :title="LEAVE_TYPE">
        <template #actions>
          <Select
            v-model="leave.fields.leaveType"
            variant="ghost"
            :options="typeOptions"
            :aria-label="LEAVE_TYPE"
            class="-me-[9px] w-auto min-w-0 max-w-56 [&_.grid]:grid-cols-[minmax(0,1fr)]"
          />
        </template>
        <p
          class="border-b px-3.5 py-2.5 text-p-sm"
          :class="overBy ? 'text-ink-red-6' : 'text-ink-gray-6'"
          :role="overBy ? 'alert' : undefined"
        >
          {{ balanceLine }}
        </p>
        <Textarea
          v-model="leave.fields.reason"
          variant="ghost"
          :aria-label="REASON"
          :placeholder="REASON_HINT"
          :rows="3"
          class="px-1.5 py-1"
        />
        <div class="flex h-10 items-center gap-3 rounded-b-7 border-t bg-surface-gray-1 px-3.5">
          <span class="lucide-user-check size-4 shrink-0 text-ink-gray-5" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate text-base text-ink-gray-7">{{ APPROVER }}</span>
          <Select
            v-if="approverOptions.length"
            v-model="leave.fields.approver"
            variant="ghost"
            :options="approverOptions"
            :aria-label="APPROVER"
            class="-me-[9px] w-auto min-w-0 max-w-56 [&_.grid]:grid-cols-[minmax(0,1fr)]"
          />
          <span v-else class="text-base text-ink-gray-5">{{ NO_APPROVER }}</span>
        </div>
      </SectionCard>

      <!-- Badge: the header is the picker itself with the balance beside it; the body is only
           the reason and the approver. -->
      <section v-else class="rounded-7 border border-outline-gray-2">
        <div class="flex h-10 items-center gap-3 border-b px-3.5">
          <span class="lucide-tree-palm size-4 shrink-0 text-ink-gray-5" aria-hidden="true" />
          <div class="flex min-w-0 flex-1">
            <Select
              v-model="leave.fields.leaveType"
              variant="ghost"
              :options="typeOptions"
              :aria-label="LEAVE_TYPE"
              class="-ms-[9px] w-auto min-w-0 max-w-56 font-medium [&_.grid]:grid-cols-[minmax(0,1fr)]"
            />
          </div>
          <Badge
            :label="balanceShort"
            :theme="overBy ? 'red' : 'gray'"
            variant="subtle"
            :role="overBy ? 'alert' : undefined"
          />
        </div>
        <Textarea
          v-model="leave.fields.reason"
          variant="ghost"
          :aria-label="REASON"
          :placeholder="REASON_HINT"
          :rows="3"
          class="px-1.5 py-1"
        />
        <div class="flex h-10 items-center gap-3 border-t px-3.5">
          <span class="lucide-user-check size-4 shrink-0 text-ink-gray-5" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate text-base text-ink-gray-7">{{ APPROVER }}</span>
          <Select
            v-if="approverOptions.length"
            v-model="leave.fields.approver"
            variant="ghost"
            :options="approverOptions"
            :aria-label="APPROVER"
            class="-me-[9px] w-auto min-w-0 max-w-56 [&_.grid]:grid-cols-[minmax(0,1fr)]"
          />
          <span v-else class="text-base text-ink-gray-5">{{ NO_APPROVER }}</span>
        </div>
      </section>
      <p class="text-p-sm text-ink-gray-5">{{ ONCE_APPROVED }}</p>
    </template>
    <Teleport defer :to="footerTo ?? 'body'" :disabled="!footerTo || !active">
      <!-- TEMPORARY Tweak panel for the review; goes with the two layouts not picked. It sits in
           the footer because a click outside the dialog closes it. -->
      <div v-if="!touch && hasLeave" class="flex items-center gap-2">
        <span class="text-xs text-ink-gray-5">{{ __('Leave card') }}</span>
        <TabButtons v-model="variant" :options="VARIANTS" />
      </div>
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
import {
  Badge,
  Button,
  LoadingIndicator,
  Select,
  Switch,
  TabButtons,
  Textarea,
  toast,
} from 'frappe-ui'
import { computed, ref } from 'vue'

import ConflictNote from '@/apps/calendar/components/ConflictNote.vue'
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
  active = true,
} = defineProps<{
  range: DayRange
  site: string
  touch?: boolean
  footerTo?: HTMLElement | null
  asideTo?: HTMLElement | null
  active?: boolean
}>()
const emit = defineEmits<{ saved: [] }>()

const LEAVE_TYPE = __('Leave type')
const HALF_DAY = __('Half day')
const HALF_DAY_DATE = __('Half day date')
const REASON = __('Reason')
const APPROVER = __('Approver')
const NO_APPROVER = __('None set in HR')
const REASON_HINT = __('Add a reason for your approver')
const BALANCE = __('Balance')
const UNPAID = __('Unpaid, so there is no balance to check')
const ONCE_APPROVED = __("Shows on your calendar once it's approved.")

// TEMPORARY, with the Tweak panel.
const VARIANTS = [
  { value: 'rows', label: __('Rows') },
  { value: 'note', label: __('Note') },
  { value: 'badge', label: __('Badge') },
]
const variant = ref('rows')

const leave = useFormLeaveApplication()
const hasLeave = computed(() => !!leave.form.data?.leave_types.length)

// What already sits on the picked days: events, time off, holidays and leave, as the event tab
// shows them.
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
  (leave.form.data?.leave_types ?? []).map((type) => ({ label: type.name, value: type.name })),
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
  (leave.form.data?.approvers ?? []).map((approver) => ({
    label: approver.full_name,
    value: approver.email,
  })),
)
const pickedApprover = computed(
  () =>
    leave.form.data?.approvers.find((approver) => approver.email === leave.fields.approver) ?? null,
)
// The balance against this leave, in one line: what is held and what is left once it is taken.
const balance = computed(() => {
  const held = leave.form.data?.leave_types.find(
    (type) => type.name === leave.fields.leaveType,
  )?.balance
  const days = leave.days.value
  if (held === null || held === undefined || days === null) return null
  return { held, after: held - days }
})
const balanceLine = computed(() => {
  if (!balance.value) return UNPAID
  const { held, after } = balance.value
  return after < 0
    ? __('{0} available, {1} short', [daysWord(held), daysWord(-after)])
    : __('{0} available, {1} after this leave', [daysWord(held), formatDays(after)])
})
const balanceShort = computed(() => {
  if (!balance.value) return __('Unpaid')
  const { held, after } = balance.value
  return after < 0
    ? __('{0} short', [daysWord(-after)])
    : __('{0} of {1} left', [formatDays(after), formatDays(held)])
})

const refusal = (error: Error) =>
  error instanceof TransportError && error.type !== 'NetworkError' ? error.message : ''
// While there is no leave to apply for: still reading, ERPNext refused, or none held.
const state = computed(() => {
  const error = leave.form.error
  if (error)
    return {
      icon: 'lucide-triangle-alert',
      text: refusal(error) || __('Could not read your leave from {0}.', [site]),
    }
  if (!leave.form.data) return { icon: 'loading', text: __('Reading your leave from {0}…', [site]) }
  return {
    icon: 'lucide-tree-palm',
    text: __('You hold no leave you can apply for on these days.'),
  }
})

// More days than the balance holds cannot be sent; the row under the leave type says why.
const ready = computed(
  () =>
    !!leave.fields.leaveType &&
    (leave.days.value ?? 0) > 0 &&
    !overBy.value &&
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
