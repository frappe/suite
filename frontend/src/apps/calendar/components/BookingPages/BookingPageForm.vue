<template>
  <form
    class="text-ink-gray-8 flex flex-col"
    :class="!isPhone && 'max-h-[85vh]'"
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
      <div
        class="flex min-w-0 flex-1 flex-col gap-4"
        :class="!isPhone && 'overflow-y-auto px-6 py-5'"
      >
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
          <div class="flex items-center gap-3 border-b px-3.5 py-3">
            <span
              class="lucide-calendar-clock text-ink-gray-5 size-4 shrink-0"
              aria-hidden="true"
            />
            <span class="flex-1 text-base font-medium">{{ __('When people can book') }}</span>
          </div>
          <div class="border-outline-gray-1 border-b p-3.5">
            <WeeklyHoursField v-model:hours="draft.hours" :error="hoursError" />
          </div>
          <dl class="flex flex-col px-3.5 py-1.5">
            <div v-for="row in rows" :key="row.key" class="flex h-9 items-center gap-3">
              <span :class="[row.icon, 'text-ink-gray-5 size-4 shrink-0']" aria-hidden="true" />
              <dt class="text-ink-gray-7 min-w-0 flex-1 truncate text-base">{{ row.label }}</dt>
              <dd class="-me-2 min-w-0 shrink">
                <Combobox
                  v-if="row.kind === 'zone'"
                  v-model="draft.time_zone"
                  trigger="button"
                  align="end"
                  variant="ghost"
                  class="max-w-44"
                  :options="timeZones"
                  :aria-label="row.label"
                />
                <Select
                  v-else
                  :model-value="row.value"
                  variant="ghost"
                  class="w-auto max-w-44"
                  :options="row.options"
                  :aria-label="row.label"
                  @update:model-value="(value) => value != null && row.set(value)"
                >
                  <template v-if="row.hint" #footer>
                    <p
                      class="border-outline-gray-1 text-p-xs text-ink-gray-5 max-w-60 border-t px-2.5 py-2"
                    >
                      {{ row.hint }}
                    </p>
                  </template>
                </Select>
              </dd>
            </div>
            <div class="flex h-9 items-center gap-3">
              <span class="lucide-tree-palm text-ink-gray-5 size-4 shrink-0" aria-hidden="true" />
              <dt :id="`${id}-holidays`" class="text-ink-gray-7 min-w-0 flex-1 truncate text-base">
                {{ __('No bookings on holidays') }}
              </dt>
              <dd>
                <Switch
                  v-model="draft.no_bookings_on_holidays"
                  :aria-labelledby="`${id}-holidays`"
                />
              </dd>
            </div>
          </dl>
        </div>

        <div class="rounded-7 border-outline-gray-2 border">
          <div class="flex items-center gap-3 border-b px-3.5 py-3">
            <span
              class="lucide-clipboard-list text-ink-gray-5 size-4 shrink-0"
              aria-hidden="true"
            />
            <span class="flex-1 text-base font-medium">{{ __('Booking form') }}</span>
          </div>
          <div class="border-outline-gray-1 border-b p-3.5">
            <QuestionsField v-model:phone="draft.phone" v-model:questions="draft.questions" />
          </div>
          <div class="flex items-center gap-3 px-3.5 py-2.5">
            <span class="lucide-mail-check text-ink-gray-5 size-4 shrink-0" aria-hidden="true" />
            <div class="min-w-0 flex-1">
              <p :id="`${id}-verify`" class="text-ink-gray-7 text-base">
                {{ __("Verify the booker's email") }}
              </p>
              <p class="text-p-sm text-ink-gray-5">
                {{ __('They type a 6-digit code we email them before the booking is made.') }}
              </p>
            </div>
            <Switch v-model="draft.verify_email" :aria-labelledby="`${id}-verify`" />
          </div>
        </div>

        <div class="rounded-7 border-outline-gray-2 border">
          <div class="flex items-center gap-3 border-b px-3.5 py-3">
            <span class="lucide-video text-ink-gray-5 size-4 shrink-0" aria-hidden="true" />
            <span class="flex-1 text-base font-medium">{{ __('Where') }}</span>
          </div>
          <dl class="flex flex-col px-3.5 py-1.5">
            <div class="flex h-9 items-center gap-3">
              <dt class="text-ink-gray-7 min-w-0 flex-1 truncate text-base">
                {{ __('Frappe Meet') }}
              </dt>
              <dd class="-me-2 min-w-0 shrink">
                <Select
                  v-model="draft.meet"
                  variant="ghost"
                  class="w-auto max-w-56"
                  :options="meetChoices"
                  :aria-label="__('Frappe Meet')"
                />
              </dd>
            </div>
            <div v-if="draft.meet === 'One room'" class="flex h-9 items-center gap-3">
              <dt class="text-ink-gray-7 min-w-0 flex-1 truncate text-base">{{ __('Room') }}</dt>
              <dd class="-me-2 min-w-0 shrink">
                <Select
                  :model-value="draft.meet_room ?? ''"
                  variant="ghost"
                  class="w-auto max-w-56"
                  :options="roomChoices"
                  :aria-label="__('Room')"
                  @update:model-value="(value) => (draft.meet_room = value ? String(value) : null)"
                />
              </dd>
            </div>
          </dl>
          <p v-if="draft.meet === 'One room'" class="text-p-sm text-ink-gray-5 px-3.5 pb-3">
            {{
              __(
                'Everyone who books keeps a link to this room, and the link works for later calls too.',
              )
            }}
          </p>
        </div>

        <ErrorMessage :message="otherError" />
      </div>

      <div
        class="shrink-0"
        :class="
          isPhone
            ? 'border-outline-gray-1 mt-5 border-t pt-5'
            : 'border-outline-gray-1 w-72 overflow-y-auto border-l px-5 py-5'
        "
      >
        <BookingPagePreview :draft />
      </div>
    </div>

    <div v-if="isPhone" class="mt-6 flex flex-col gap-2 *:w-full">
      <Button
        type="submit"
        :label="__('Save')"
        variant="solid"
        size="md"
        :disabled="!draft.title.trim()"
        :loading="create.isPending || update.isPending"
      />
    </div>
    <div v-else class="flex justify-end gap-2 border-t px-6 py-3.5">
      <Button :label="__('Cancel')" variant="outline" @click="emit('done')" />
      <Button
        type="submit"
        :label="__('Save')"
        variant="solid"
        class="min-w-16"
        :disabled="!draft.title.trim()"
        :loading="create.isPending || update.isPending"
      />
    </div>
  </form>
</template>

<script setup lang="ts">
import { Button, Combobox, ErrorMessage, FormControl, Select, Switch } from 'frappe-ui'
import { Ellipsis, X } from 'lucide-vue-next'
import { DialogTitle } from 'reka-ui'
import { computed, reactive, ref, useId, watch } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import BookingPagePreview from '@/apps/calendar/components/BookingPages/BookingPagePreview.vue'
import QuestionsField from '@/apps/calendar/components/BookingPages/QuestionsField.vue'
import WeeklyHoursField from '@/apps/calendar/components/BookingPages/WeeklyHoursField.vue'
import { useBookingPages } from '@/apps/calendar/composables/bookingPages'
import {
  choicesWith,
  draftOf,
  newDraft,
  settingsOf,
  slugify,
  type BookingPageDraft,
  type HostedBookingPage,
} from '@/apps/calendar/utils/bookingPage'
import { confirm, failureLine, toast } from '@/platform/feedback'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { userTimeZone } from '@/platform/time-zone'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

const { page } = defineProps<{ page?: HostedBookingPage; title: string; isPhone?: boolean }>()
const emit = defineEmits<{ done: [] }>()

const id = useId()

const LENGTHS = [15, 30, 45, 60, 90, 120]
const BUFFERS = [0, 5, 10, 15, 30, 60]
const NOTICES = [0, 30, 60, 120, 240, 480, 720, 1440, 2880, 10080]
const HORIZONS = [7, 14, 30, 60, 90]

const intervalChoices: { label: string; value: BookingPageDraft['slot_interval'] }[] = [
  { label: __('Back to back'), value: 'Length' },
  { label: __('Every 15 min'), value: '15' },
  { label: __('Every 30 min'), value: '30' },
]

const meetChoices = [
  { label: __('New room per booking'), value: 'New room' },
  { label: __('Same room every time'), value: 'One room' },
]

type Choice = string | number
interface SelectRow {
  kind: 'select'
  key: string
  label: string
  icon: string
  hint?: string
  options: { label: string; value: Choice }[]
  value: Choice
  set: (value: Choice) => void
}
interface ZoneRow {
  kind: 'zone'
  key: string
  label: string
  icon: string
}

const rows = computed((): (SelectRow | ZoneRow)[] => [
  {
    kind: 'select',
    key: 'length',
    label: __('Length'),
    icon: 'lucide-clock',
    options: choicesWith(LENGTHS, draft.length),
    value: draft.length,
    set: (value) => (draft.length = Number(value)),
  },
  { kind: 'zone', key: 'zone', label: __('Time zone'), icon: 'lucide-globe' },
  {
    kind: 'select',
    key: 'interval',
    label: __('Start times'),
    icon: 'lucide-list-ordered',
    hint: __('How far apart the times people pick from are.'),
    options: intervalChoices,
    value: draft.slot_interval,
    set: (value: Choice) => {
      const choice = intervalChoices.find((option) => option.value === String(value))
      if (choice) draft.slot_interval = choice.value
    },
  },
  {
    kind: 'select',
    key: 'buffer',
    label: __('Buffer'),
    icon: 'lucide-coffee',
    hint: __(
      'Free time kept before and after each booking. Times that would cut into it are not offered.',
    ),
    options: choicesWith(BUFFERS, draft.buffer),
    value: draft.buffer,
    set: (value: Choice) => (draft.buffer = Number(value)),
  },
  {
    kind: 'select',
    key: 'notice',
    label: __('Minimum notice'),
    icon: 'lucide-hourglass',
    hint: __('The soonest someone can book, counted from now.'),
    options: choicesWith(NOTICES, draft.minimum_notice),
    value: draft.minimum_notice,
    set: (value: Choice) => (draft.minimum_notice = Number(value)),
  },
  {
    kind: 'select',
    key: 'days',
    label: __('Bookable within'),
    icon: 'lucide-calendar-range',
    hint: __('How far ahead people can book, counted from today.'),
    options: choicesWith(HORIZONS, draft.days_ahead, (days) => __('Next {0} days', [days])),
    value: draft.days_ahead,
    set: (value: Choice) => (draft.days_ahead = Number(value)),
  },
])

const zones = useQuery(api.suite.locales.timezones)
const timeZones = computed(() => {
  const known = zones.data?.timezones ?? []
  const all = known.includes(draft.time_zone) ? known : [draft.time_zone, ...known]
  return all.map((zone) => ({ label: zone, value: zone }))
})

const draft = reactive(page ? draftOf(page) : newDraft(userTimeZone()))
const rooms = useQuery(api.meet.rooms.defaultInvite, () => (draft.meet === 'One room' ? {} : false))
const roomChoices = computed(() => [
  { label: __('Pick a room'), value: '' },
  ...(rooms.data?.rooms ?? []).map((room) => ({
    label: room.title || room.room,
    value: room.room,
  })),
])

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

async function save() {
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
