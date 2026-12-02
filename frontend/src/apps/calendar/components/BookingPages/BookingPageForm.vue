<template>
  <form class="flex flex-col gap-4" @submit.prevent="save">
    <FormControl
      v-model="draft.title"
      :label="__('Title')"
      :placeholder="__('Intro call')"
      variant="outline"
      :required="true"
    />
    <FormControl
      :model-value="draft.slug"
      :label="__('Link')"
      :description="linkOf(draft.slug || '…')"
      variant="outline"
      :error="slugError"
      @update:model-value="editSlug"
    />
    <FormControl
      v-model="draft.description"
      type="textarea"
      :label="__('Description')"
      :placeholder="__('What the call is for, shown to the person booking')"
      variant="outline"
      :rows="3"
    />
    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <FormControl
        type="select"
        :label="__('Length')"
        variant="outline"
        :options="minuteChoices(LENGTHS, draft.length)"
        :model-value="String(draft.length)"
        @update:model-value="(value: string) => (draft.length = Number(value))"
      />
      <FormControl
        v-model="draft.slot_interval"
        type="select"
        :label="__('Slots start every')"
        variant="outline"
        :options="intervalChoices"
      />
      <FormControl
        type="select"
        :label="__('Buffer before and after')"
        variant="outline"
        :options="minuteChoices(BUFFERS, draft.buffer)"
        :model-value="String(draft.buffer)"
        @update:model-value="(value: string) => (draft.buffer = Number(value))"
      />
      <FormControl
        type="select"
        :label="__('Minimum notice')"
        variant="outline"
        :options="minuteChoices(NOTICES, draft.minimum_notice)"
        :model-value="String(draft.minimum_notice)"
        @update:model-value="(value: string) => (draft.minimum_notice = Number(value))"
      />
      <FormControl
        type="number"
        :label="__('Days ahead')"
        variant="outline"
        :min="1"
        :max="365"
        :model-value="draft.days_ahead"
        @update:model-value="(value: string | number) => (draft.days_ahead = Number(value))"
      />
      <FormControl
        v-model="draft.time_zone"
        type="combobox"
        :label="__('Time zone')"
        variant="outline"
        :options="timeZones"
      />
    </div>
    <WeeklyHoursField v-model:hours="draft.hours" :error="hoursError" />
    <ErrorMessage :message="otherError" />
    <div
      :class="
        isPhone
          ? 'mt-6 flex flex-col gap-2 *:w-full'
          : 'flex items-center justify-end gap-2 border-t border-outline-gray-1 pt-4'
      "
    >
      <Button
        v-if="page && !isPhone"
        :label="__('Delete')"
        theme="red"
        class="me-auto"
        @click="remove"
      />
      <Button
        type="submit"
        :label="page ? __('Save') : __('Create page')"
        variant="solid"
        :size="isPhone ? 'md' : 'sm'"
        :disabled="!draft.title.trim()"
        :loading="create.isPending || update.isPending"
      />
      <Button v-if="page && isPhone" :label="__('Delete')" theme="red" size="md" @click="remove" />
    </div>
  </form>
</template>

<script setup lang="ts">
import { Button, ErrorMessage, FormControl } from 'frappe-ui'
import { computed, reactive, ref, watch } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import WeeklyHoursField from '@/apps/calendar/components/BookingPages/WeeklyHoursField.vue'
import {
  draftOf,
  minuteChoices,
  newDraft,
  settingsOf,
  slugify,
  type HostedBookingPage,
} from '@/apps/calendar/utils/bookingPage'
import { confirm, failureLine, toast } from '@/platform/feedback'
import { userTimeZone } from '@/platform/time-zone'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

const { page } = defineProps<{ page?: HostedBookingPage; isPhone?: boolean }>()
const emit = defineEmits<{ done: [] }>()

const LENGTHS = [15, 30, 45, 60, 90, 120]
const BUFFERS = [0, 5, 10, 15, 30, 60]
const NOTICES = [0, 30, 60, 120, 240, 480, 720, 1440, 2880, 10080]

const intervalChoices = [
  { label: __('Length of the meeting'), value: 'Length' },
  { label: __('15 min'), value: '15' },
  { label: __('30 min'), value: '30' },
]

const zones = useQuery(api.suite.locales.timezones)
const timeZones = computed(() => {
  const known = zones.data?.timezones ?? []
  const all = known.includes(draft.time_zone) ? known : [draft.time_zone, ...known]
  return all.map((zone) => ({ label: zone, value: zone }))
})

const draft = reactive(page ? draftOf(page) : newDraft(userTimeZone()))
const slugEdited = ref(Boolean(page))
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

function linkOf(slug: string) {
  return `${window.location.host}/book/${slug}`
}

const create = useMutation(api.calendar.bookingPages.create, { silent: true })
const update = useMutation(api.calendar.bookingPages.update, { silent: true })
const deletePage = useMutation(api.calendar.bookingPages.delete)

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
    await create.run(settings)
    toast.success(__('Booking page created'))
  }
  emit('done')
}

async function remove() {
  if (!page) return
  const agreed = await confirm({
    title: __('Delete this booking page?'),
    message: __('Its link will stop working. This cannot be undone.'),
    confirmLabel: __('Delete page'),
    destructive: true,
  })
  if (!agreed) return
  await deletePage.run({ page: page.name })
  toast.success(__('Booking page deleted'))
  emit('done')
}
</script>
