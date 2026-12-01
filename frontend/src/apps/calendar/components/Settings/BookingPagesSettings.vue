<template>
  <SettingsPage :title="__('Booking pages')" :description="DESCRIPTION">
    <template v-if="onPhonePage || !editing" #actions>
      <Button
        icon-left="lucide-plus"
        :label="onPhonePage ? __('New') : __('New page')"
        :variant="onPhonePage ? 'ghost' : 'subtle'"
        :size="onPhonePage ? 'md' : 'sm'"
        @click="openForm()"
      />
    </template>

    <div v-if="editing && !onPhonePage" class="flex flex-col gap-4">
      <SettingsDialogBack
        :title="formTitle"
        :label="__('Back to booking pages')"
        @back="closeForm"
      />
      <BookingPageForm :key="formKey" :page="editing.page" @done="closeForm" />
    </div>

    <Teleport v-if="onPhonePage" :to="pageEl ?? 'body'" :disabled="!pageEl">
      <SettingsPhonePage
        :open="part.shown.value && !!editing"
        :title="formTitle"
        @back="part.close"
      >
        <div class="px-4 pb-8 pt-2">
          <BookingPageForm
            v-if="editing"
            :key="formKey"
            :page="editing.page"
            is-phone
            @done="part.close"
          />
        </div>
      </SettingsPhonePage>
    </Teleport>

    <div v-if="onPhonePage || !editing">
      <div v-if="pages.data?.length">
        <SettingsListRow
          v-for="page in pages.data"
          :key="page.name"
          :title="page.title"
          :options="pageOptions(page)"
          :menu-label="__('More for {0}', [page.title])"
          @open="openForm(page)"
        >
          <span class="flex min-w-0 flex-1 flex-col gap-0.5 py-2 text-base max-sm:py-2.5">
            <span class="truncate" :class="isOn(page) ? 'text-ink-gray-8' : 'text-ink-gray-5'">{{
              page.title
            }}</span>
            <span class="text-ink-gray-5 truncate text-sm">
              {{ __('{0} · /book/{1}', [minutesLabel(page.length), page.slug]) }}
            </span>
          </span>
          <template #trailing>
            <Button
              variant="ghost"
              icon="lucide-link"
              :tooltip="__('Copy link')"
              :aria-label="__('Copy link to {0}', [page.title])"
              @click="copyLink(page)"
            />
            <Switch
              class="mx-1"
              size="sm"
              :model-value="isOn(page)"
              :aria-label="__('Take bookings on {0}', [page.title])"
              @update:model-value="(on: boolean) => switchPage(page, on)"
            />
          </template>
        </SettingsListRow>
      </div>
      <SettingsEmptyList
        v-else-if="pages.data"
        :title="__('No booking pages yet')"
        :description="
          __(
            'A booking page lets people outside your company pick a free time with you. Create one to share its link.',
          )
        "
      />
    </div>
  </SettingsPage>
</template>

<script setup lang="ts">
import { Button, Switch } from 'frappe-ui'
import { Edit2, Trash2 } from 'lucide-vue-next'
import { computed, inject, reactive, shallowRef, watch } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import BookingPageForm from '@/apps/calendar/components/Settings/BookingPageForm.vue'
import { minutesLabel, type HostedBookingPage } from '@/apps/calendar/utils/bookingPage'
import { confirm, toast } from '@/platform/feedback'
import { SETTINGS_PHONE_PAGE_EL } from '@/platform/settings'
import { useSettingsPartPage } from '@/platform/settings/partPage'
import SettingsDialogBack from '@/platform/settings/SettingsDialogBack.vue'
import SettingsEmptyList from '@/platform/settings/SettingsEmptyList.vue'
import SettingsListRow from '@/platform/settings/SettingsListRow.vue'
import SettingsPage from '@/platform/settings/SettingsPage.vue'
import SettingsPhonePage from '@/platform/settings/SettingsPhonePage.vue'
import { translate as __ } from '@/platform/translation'

const DESCRIPTION = __('Pages where people outside your company pick a free time with you.')

const onPhonePage = inject('app-settings-mobile-page', false)
const pageEl = inject(SETTINGS_PHONE_PAGE_EL, null)
const part = useSettingsPartPage()

const pages = useQuery(api.calendar.bookingPages.list, {})

const editing = shallowRef<{ page?: HostedBookingPage }>()
let opened = 0
const formKey = computed(() => `${editing.value?.page?.name ?? 'new'}-${opened}`)
const formTitle = computed(() => editing.value?.page?.title ?? __('New booking page'))

function openForm(page?: HostedBookingPage) {
  opened += 1
  editing.value = { page }
  if (onPhonePage) part.open()
}

function closeForm() {
  editing.value = undefined
}

function linkOf(page: HostedBookingPage) {
  return new URL(`/book/${page.slug}`, window.location.origin).href
}

async function copyLink(page: HostedBookingPage) {
  try {
    await navigator.clipboard.writeText(linkOf(page))
  } catch {
    toast.error(__('Could not copy the link'))
    return
  }
  toast.success(__('Link copied'))
}

const switching = reactive(new Map<string, boolean>())
function isOn(page: HostedBookingPage) {
  return switching.get(page.name) ?? page.enabled
}

const update = useMutation(api.calendar.bookingPages.update)
async function switchPage(page: HostedBookingPage, on: boolean) {
  switching.set(page.name, on)
  try {
    await update.run({ page: page.name, enabled: on })
  } catch (error) {
    switching.delete(page.name)
    throw error
  }
  toast.success(on ? __('Booking page turned on') : __('Booking page turned off'))
}
watch(
  () => pages.data,
  () => switching.clear(),
)

const deletePage = useMutation(api.calendar.bookingPages.delete)
async function remove(page: HostedBookingPage) {
  const agreed = await confirm({
    title: __('Delete this booking page?'),
    message: __('Its link will stop working. This cannot be undone.'),
    confirmLabel: __('Delete page'),
    destructive: true,
  })
  if (!agreed) return
  await deletePage.run({ page: page.name })
  toast.success(__('Booking page deleted'))
}

function pageOptions(page: HostedBookingPage) {
  return [
    { label: __('Edit'), icon: Edit2, onClick: () => openForm(page) },
    { label: __('Delete'), icon: Trash2, theme: 'red' as const, onClick: () => remove(page) },
  ]
}
</script>
