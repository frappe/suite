<template>
  <form
    class="text-ink-gray-8 flex flex-col"
    :class="!isPhone && 'h-[min(90vh,56rem)]'"
    @submit.prevent="save"
  >
    <div v-if="!isPhone" class="flex items-center border-b px-6 py-4">
      <DialogTitle class="text-md font-semibold">{{ title }}</DialogTitle>
      <div class="ml-auto flex items-center gap-1">
        <AdaptiveDropdown
          v-if="page"
          :options="pageOptions(page, { onDeleted: () => emit('done') })"
          :title="page.title"
        >
          <Button variant="ghost" :aria-label="__('Booking page options')">
            <template #icon><Ellipsis :size="18" class="icon text-ink-gray-5" /></template>
          </Button>
        </AdaptiveDropdown>
        <Button variant="ghost" :aria-label="__('Close')" @click="emit('done')">
          <template #icon><X :size="18" class="icon text-ink-gray-5" /></template>
        </Button>
      </div>
    </div>

    <div class="flex min-h-0 flex-1" :class="isPhone ? 'flex-col' : ''">
      <div class="flex min-h-0 min-w-0 flex-1 flex-col">
        <div
          ref="column"
          class="flex min-w-0 flex-1 flex-col gap-4"
          :class="!isPhone && 'overflow-y-auto px-6 py-5'"
        >
          <template v-if="view === 'form'">
            <SettingsRow
              class="!py-0"
              :title="__('Verify the booker\'s email')"
              :description="
                __('They type a 6-digit code we email them before the booking is made.')
              "
            >
              <Switch v-model="draft.verify_email" />
            </SettingsRow>
            <QuestionsField v-model:questions="draft.questions" />
          </template>

          <template v-else>
            <div class="flex flex-col gap-1.5">
              <div @focusin="editingTitle = true" @focusout="editingTitle = false">
                <FormControl
                  v-model="draft.title"
                  :label="__('Title')"
                  :placeholder="__('Intro call')"
                  :required="true"
                  :autofocus="!page && !isPhone"
                />
              </div>
              <div class="text-ink-gray-5 flex h-6 items-center text-sm">
                <span class="lucide-link me-1 size-3.5 shrink-0" aria-hidden="true" />
                <label :for="`${id}-slug`" class="sr-only">{{ __('Link') }}</label>
                <span class="min-w-0 shrink truncate">{{ linkOf('') }}</span>
                <span class="grid min-w-8 max-w-full">
                  <span
                    aria-hidden="true"
                    class="invisible col-start-1 row-start-1 overflow-hidden whitespace-pre border border-transparent px-0.5 text-sm"
                    >{{ draft.slug || slugPlaceholder }}</span
                  >
                  <input
                    :id="`${id}-slug`"
                    :value="draft.slug"
                    size="1"
                    :placeholder="slugPlaceholder"
                    :aria-invalid="slugError ? true : undefined"
                    class="rounded-3 text-ink-gray-8 placeholder:text-ink-gray-4 hover:bg-surface-gray-2 focus:border-outline-gray-4 focus:bg-surface-base col-start-1 row-start-1 w-full border border-transparent bg-transparent px-0.5 py-0.5 text-sm outline-none transition-colors focus:shadow-sm focus:ring-0"
                    @input="editSlug(($event.target as HTMLInputElement).value)"
                    @focus="editingSlug = true"
                    @blur="editingSlug = false"
                    @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
                  />
                </span>
                <Button
                  v-if="draft.slug.trim() && !editingSlug && !editingTitle"
                  variant="ghost"
                  size="xs"
                  icon="lucide-copy"
                  :aria-label="__('Copy link')"
                  @click="copyLink({ slug: draft.slug.trim() })"
                />
              </div>
              <ErrorMessage :message="slugError" />
            </div>
            <FormControl
              v-model="draft.description"
              type="textarea"
              :label="__('Description')"
              :placeholder="__('What the call is for, shown to the person booking')"
              :rows="2"
            />

            <div class="rounded-7 border-outline-gray-2 border">
              <div class="flex h-10 items-center gap-3 border-b px-3.5">
                <span
                  class="lucide-calendar-check text-ink-gray-5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span class="leading-tighter flex-1 text-base font-medium">{{
                  __('Booking rules')
                }}</span>
              </div>
              <dl class="flex flex-col px-3.5 py-1.5">
                <div v-for="row in rows" :key="row.key" class="flex h-9 items-center gap-3">
                  <span :class="[row.icon, 'text-ink-gray-5 size-4 shrink-0']" aria-hidden="true" />
                  <dt class="text-ink-gray-7 leading-tighter min-w-0 flex-1 truncate text-base">
                    {{ row.label }}
                  </dt>
                  <dd class="-me-2 min-w-0 shrink">
                    <Select
                      :model-value="row.value"
                      variant="ghost"
                      class="w-auto max-w-44"
                      :options="row.options"
                      :aria-label="row.label"
                      @update:model-value="(value) => value != null && row.set(value)"
                    >
                      <template v-if="row.key === 'calendar'" #item-prefix="{ item }">
                        <span
                          class="size-2.5 shrink-0 rounded-full"
                          :style="{ background: eventColor(item.color) }"
                        />
                      </template>
                    </Select>
                  </dd>
                </div>
              </dl>
            </div>

            <div class="rounded-7 border-outline-gray-2 border">
              <div class="flex h-10 items-center gap-3 border-b px-3.5">
                <span
                  class="lucide-calendar-clock text-ink-gray-5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span class="leading-tighter flex-1 text-base font-medium">{{
                  __('Weekly hours')
                }}</span>
                <Combobox
                  v-model="draft.time_zone"
                  trigger="button"
                  align="end"
                  variant="ghost"
                  class="-me-2 max-w-44"
                  :options="timeZones"
                  :aria-label="__('Time zone')"
                />
              </div>
              <div class="p-3.5">
                <WeeklyHoursField v-model:hours="draft.hours" :error="hoursError" />
              </div>
            </div>

            <MeetCallCard
              :on="draft.meet !== 'No room'"
              :rooms="rooms.data?.rooms ?? []"
              :label="roomLabel"
              :url="roomUrl"
              :new-label="__('New for each booking')"
              @toggle="(on) => (draft.meet = on ? 'New room' : 'No room')"
              @pick="pickRoom"
            />
          </template>

          <ErrorMessage :message="otherError" />
        </div>
      </div>

      <div
        :class="
          isPhone
            ? 'border-outline-gray-1 mt-5 border-t pt-5'
            : 'border-outline-gray-1 bg-surface-gray-1 min-w-0 flex-1 overflow-y-auto border-l p-5'
        "
      >
        <BookingPagePreview :draft :showing="view" />
      </div>
    </div>

    <div v-if="isPhone" class="mt-6 flex flex-col gap-2 *:w-full">
      <Button
        type="submit"
        :label="submitLabel"
        variant="solid"
        size="md"
        :icon-right="continuing ? 'lucide-chevron-right' : undefined"
        :disabled="!draft.title.trim()"
        :loading="create.isPending || update.isPending"
      />
      <Button
        v-if="view === 'form'"
        :label="__('Back')"
        variant="subtle"
        size="md"
        icon-left="lucide-chevron-left"
        @click="view = 'page'"
      />
      <Button
        v-else-if="page"
        :label="__('Booking form')"
        variant="subtle"
        size="md"
        icon-right="lucide-chevron-right"
        @click="view = 'form'"
      />
    </div>
    <div v-else class="flex items-center gap-2 border-t px-6 py-3.5">
      <Button
        v-if="view === 'form'"
        :label="__('Back')"
        variant="subtle"
        icon-left="lucide-chevron-left"
        @click="view = 'page'"
      />
      <Button
        v-else-if="page"
        :label="__('Booking form')"
        variant="subtle"
        icon-right="lucide-chevron-right"
        @click="view = 'form'"
      />
      <div class="ms-auto flex gap-2">
        <Button :label="__('Cancel')" variant="outline" @click="emit('done')" />
        <Button
          type="submit"
          :label="submitLabel"
          variant="solid"
          class="min-w-16"
          :icon-right="continuing ? 'lucide-chevron-right' : undefined"
          :disabled="!draft.title.trim()"
          :loading="create.isPending || update.isPending"
        />
      </div>
    </div>
  </form>
</template>

<script setup lang="ts">
import { Button, Combobox, ErrorMessage, FormControl, Select, SettingsRow, Switch } from 'frappe-ui'
import { Ellipsis, X } from 'lucide-vue-next'
import { DialogTitle } from 'reka-ui'
import { computed, nextTick, reactive, ref, useId, useTemplateRef, watch } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import BookingPagePreview from '@/apps/calendar/components/BookingPages/BookingPagePreview.vue'
import QuestionsField from '@/apps/calendar/components/BookingPages/QuestionsField.vue'
import WeeklyHoursField from '@/apps/calendar/components/BookingPages/WeeklyHoursField.vue'
import MeetCallCard from '@/apps/calendar/components/MeetCallCard.vue'
import { useBookingPages } from '@/apps/calendar/composables/bookingPages'
import { getMeetUrl } from '@/apps/calendar/utils'
import {
  choicesWith,
  draftOf,
  newDraft,
  settingsOf,
  slugify,
  type BookingPageDraft,
  type HostedBookingPage,
} from '@/apps/calendar/utils/bookingPage'
import { calendarColor, calendarLabel, defaultCalendar } from '@/apps/calendar/utils/calendars'
import { eventColor } from '@/apps/calendar/utils/color'
import { confirm, failureLine, toast } from '@/platform/feedback'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { userTimeZone } from '@/platform/time-zone'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

const { page } = defineProps<{ page?: HostedBookingPage; title: string; isPhone?: boolean }>()
const emit = defineEmits<{ done: [] }>()

const id = useId()
const view = ref<'page' | 'form'>('page')
const column = useTemplateRef('column')

watch(view, async () => {
  await nextTick()
  if (column.value) column.value.scrollTop = 0
})

const LENGTHS = [15, 30, 45, 60, 90, 120]
const BUFFERS = [0, 5, 10, 15, 30, 60]
const NOTICES = [0, 30, 60, 120, 240, 480, 720, 1440, 2880, 10080]
const HORIZONS = [7, 14, 30, 60, 90]

const intervalChoices: { label: string; value: BookingPageDraft['slot_interval'] }[] = [
  { label: __('Back to back'), value: 'Length' },
  { label: __('Every 15 min'), value: '15' },
  { label: __('Every 30 min'), value: '30' },
]

type Choice = string | number
interface SelectRow {
  key: string
  label: string
  icon: string
  options: { label: string; value: Choice; color?: string }[]
  value: Choice
  set: (value: Choice) => void
}

const rows = computed((): SelectRow[] => [
  {
    key: 'length',
    label: __('Length'),
    icon: 'lucide-clock',
    options: choicesWith(LENGTHS, draft.length),
    value: draft.length,
    set: (value) => (draft.length = Number(value)),
  },
  {
    key: 'interval',
    label: __('Start times'),
    icon: 'lucide-list-ordered',
    options: intervalChoices,
    value: draft.slot_interval,
    set: (value: Choice) => {
      const choice = intervalChoices.find((option) => option.value === String(value))
      if (choice) draft.slot_interval = choice.value
    },
  },
  {
    key: 'buffer',
    label: __('Buffer'),
    icon: 'lucide-coffee',
    options: choicesWith(BUFFERS, draft.buffer),
    value: draft.buffer,
    set: (value: Choice) => (draft.buffer = Number(value)),
  },
  {
    key: 'notice',
    label: __('Minimum notice'),
    icon: 'lucide-hourglass',
    options: choicesWith(NOTICES, draft.minimum_notice),
    value: draft.minimum_notice,
    set: (value: Choice) => (draft.minimum_notice = Number(value)),
  },
  {
    key: 'days',
    label: __('Bookable within'),
    icon: 'lucide-calendar-range',
    options: choicesWith(HORIZONS, draft.days_ahead, (days) => __('Next {0} days', [days])),
    value: draft.days_ahead,
    set: (value: Choice) => (draft.days_ahead = Number(value)),
  },
  ...(calendarChoices.value.length > 1
    ? [
        {
          key: 'calendar',
          label: __('Calendar'),
          icon: 'lucide-calendar',
          options: calendarChoices.value,
          value: draft.calendar,
          set: (value: Choice) => (draft.calendar = String(value)),
        },
      ]
    : []),
])

const zones = useQuery(api.suite.locales.timezones)
const timeZones = computed(() => {
  const known = zones.data?.timezones ?? []
  const all = known.includes(draft.time_zone) ? known : [draft.time_zone, ...known]
  return all.map((zone) => ({ label: zone, value: zone }))
})

const draft = reactive(page ? draftOf(page) : newDraft(userTimeZone()))

const mailAccount = useQuery(api.mail.account.get, {})
const personalAccount = computed(
  () => mailAccount.data?.accounts.find((account) => account.is_personal)?.id,
)
const ownCalendars = useQuery(api.calendar.calendars.list, () =>
  personalAccount.value ? { account: personalAccount.value } : false,
)
const calendarChoices = computed(() =>
  (ownCalendars.data ?? [])
    .filter(
      (calendar) =>
        calendar.account === personalAccount.value &&
        (calendar.may_write_all || calendar.name === draft.calendar),
    )
    .map((calendar) => ({
      label: calendarLabel(calendar).label,
      value: calendar.name,
      color: calendarColor(ownCalendars.data, calendar.name),
    })),
)
watch(
  () => ownCalendars.data,
  (calendars) => {
    const own = calendars?.filter((calendar) => calendar.account === personalAccount.value)
    if (!draft.calendar) draft.calendar = defaultCalendar(own)?.name ?? ''
  },
  { immediate: true },
)

const rooms = useQuery(api.meet.rooms.defaultInvite, () => (draft.meet !== 'No room' ? {} : false))
const pickedRoom = computed(() =>
  draft.meet === 'One room'
    ? rooms.data?.rooms.find((room) => room.room === draft.meet_room)
    : undefined,
)
const roomUrl = computed(() =>
  pickedRoom.value
    ? getMeetUrl(pickedRoom.value.meeting_url) || pickedRoom.value.meeting_url
    : undefined,
)
const roomLabel = computed(() => {
  if (draft.meet !== 'One room') return __('New for each booking')
  if (!pickedRoom.value) return __('Pick a meet')
  return pickedRoom.value.title || `meet/${pickedRoom.value.room}`
})
function pickRoom(url: string | null) {
  const room = url && rooms.data?.rooms.find((option) => option.meeting_url === url)
  draft.meet = room ? 'One room' : 'New room'
  draft.meet_room = room ? room.room : null
}

const slugEdited = ref(Boolean(page))
const editingSlug = ref(false)
const editingTitle = ref(false)
watch(
  () => draft.title,
  (title) => {
    if (!slugEdited.value) draft.slug = slugify(title)
  },
)
function editSlug(slug: string) {
  slugEdited.value = true
  draft.slug = slug
}

const slugPlaceholder = slugify(__('Intro call'))
const host = window.location.host
function linkOf(slug: string) {
  return `${host}/book/${slug}`
}

const { copyLink, pageOptions } = useBookingPages()

const create = useMutation(api.calendar.bookingPages.create, { silent: true })
const update = useMutation(api.calendar.bookingPages.update, { silent: true })

const refusal = computed(() => (page ? update.error : create.error))
function refused(type: string) {
  const error = refusal.value
  return error instanceof TransportError && error.type === type ? failureLine(error) : undefined
}
const slugError = computed(() => refused('BookingSlugRefused'))
const hoursError = computed(() => refused('BookingHoursRefused'))
const otherError = computed(() =>
  refusal.value && !slugError.value && !hoursError.value ? failureLine(refusal.value) : undefined,
)
watch([slugError, hoursError], ([slug, hours]) => {
  if (slug || hours) view.value = 'page'
})
function forgetRefusal(shown: string | undefined) {
  if (shown) (page ? update : create).reset()
}
watch(
  () => draft.slug,
  () => forgetRefusal(slugError.value),
)
watch(
  () => draft.hours,
  () => forgetRefusal(hoursError.value),
  { deep: true },
)

const continuing = computed(() => !page && view.value === 'page')
const submitLabel = computed(() => {
  if (page) return __('Save')
  return continuing.value ? __('Continue') : __('Create')
})

async function save() {
  if (continuing.value) {
    view.value = 'form'
    return
  }
  const settings = settingsOf(draft)
  if (page && settings.slug !== page.slug) {
    const agreed = await confirm({
      title: __('Change the link?'),
      message: __(
        'The old link, {0}, will stop working. Anyone who has it will not find the page.',
        [linkOf(page.slug)],
      ),
      confirmLabel: __('Change link'),
    })
    if (!agreed) return
  }
  if (!page) {
    const agreed = await confirm({
      title: __('Create this booking page?'),
      message: __('Anyone with the link, {0}, can book time on your calendar.', [
        linkOf(draft.slug.trim()),
      ]),
      confirmLabel: __('Create'),
    })
    if (!agreed) return
  }

  if (page) {
    await update.run({ page: page.name, ...settings })
    toast.success(__('Booking page saved'))
  } else {
    const created = await create.run(settings)
    toast.success(__('Booking page created'), {
      action: { label: __('Copy link'), onClick: () => copyLink(created) },
    })
  }
  emit('done')
}
</script>
