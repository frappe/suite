<template>
  <template v-if="isMobile">
    <div class="text-ink-gray-5 relative px-3 pb-1 pt-3 text-sm">
      {{ __('Booking pages') }}
      <button
        type="button"
        class="text-ink-gray-5 absolute right-2 top-3 flex size-4 items-center justify-center after:absolute after:-inset-3"
        :aria-label="__('New booking page')"
        @click="openForm()"
      >
        <span class="lucide-plus size-3.5" aria-hidden="true" />
      </button>
    </div>
    <div class="flex flex-col gap-0.5">
      <AdaptiveDropdown
        v-for="page in pages.data ?? []"
        :key="page.name"
        :options="pageOptions(page)"
        :title="page.title"
      >
        <button
          type="button"
          class="flex w-full items-center gap-3 rounded-6 px-3 py-2.5 text-base text-ink-gray-8 active:bg-surface-gray-1"
        >
          <span class="grid size-[18px] shrink-0 place-items-center">
            <span
              class="lucide-calendar-check size-4"
              :class="isOn(page) ? 'text-ink-gray-6' : 'text-ink-gray-4'"
              aria-hidden="true"
            />
          </span>
          <span class="flex-1 truncate text-left" :class="!isOn(page) && 'text-ink-gray-4'">
            {{ page.title }}
          </span>
          <span v-if="!isOn(page)" class="text-ink-gray-4 shrink-0 text-sm">{{ __('Off') }}</span>
        </button>
      </AdaptiveDropdown>
    </div>
  </template>

  <div v-else class="relative mt-4">
    <Tooltip :text="__('New booking page')">
      <button
        type="button"
        class="text-ink-gray-5 hover:text-ink-gray-8 absolute right-2 top-1.5 z-10 flex size-4 items-center justify-center"
        :aria-label="__('New booking page')"
        @click="openForm()"
      >
        <span class="lucide-plus size-3.5" aria-hidden="true" />
      </button>
    </Tooltip>
    <SidebarSection
      v-model:collapsed="collapsed"
      :label="__('Booking pages')"
      collapsible
      class="!mt-0"
    >
      <SidebarItem
        v-for="page in pages.data ?? []"
        :key="page.name"
        :label="page.title"
        :on-click="() => openForm(page)"
      >
        <template #prefix>
          <span class="grid size-4 place-items-center">
            <span
              class="lucide-calendar-check size-4"
              :class="isOn(page) ? 'text-ink-gray-6' : 'text-ink-gray-4'"
              aria-hidden="true"
            />
          </span>
        </template>
        <span class="truncate text-sm" :class="!isOn(page) && 'text-ink-gray-4'">
          {{ page.title }}
        </span>
        <template #suffix>
          <span v-if="!isOn(page)" class="text-ink-gray-4 me-1 text-sm">{{ __('Off') }}</span>
          <AdaptiveDropdown :options="pageOptions(page)" :title="page.title">
            <Button
              variant="ghost"
              class="!bg-transparent"
              :aria-label="__('More for {0}', [page.title])"
              @click.stop
            >
              <template #icon>
                <Ellipsis
                  class="size-4 text-ink-gray-6 opacity-0 group-hover/sidebar-item:opacity-100 group-focus-within/sidebar-item:opacity-100 [@media(hover:none)]:opacity-100"
                />
              </template>
            </Button>
          </AdaptiveDropdown>
        </template>
      </SidebarItem>
    </SidebarSection>
  </div>

  <AdaptiveDialog
    v-model:open="formOpen"
    :title="editing?.title ?? __('New booking page')"
    size="2xl"
  >
    <BookingPageForm
      v-if="formOpen"
      :key="formKey"
      :page="editing"
      :is-phone="isMobile"
      @done="formOpen = false"
    />
  </AdaptiveDialog>
</template>

<script setup lang="ts">
import { Button, SidebarItem, SidebarSection, Tooltip } from 'frappe-ui'
import { Ellipsis, ExternalLink, Link, Pencil, Power, PowerOff } from 'lucide-vue-next'
import { reactive, ref, shallowRef, watch } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import BookingPageForm from '@/apps/calendar/components/BookingPages/BookingPageForm.vue'
import type { HostedBookingPage } from '@/apps/calendar/utils/bookingPage'
import { toast } from '@/platform/feedback'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { translate as __ } from '@/platform/translation'

const { isMobile } = defineProps<{ isMobile: boolean }>()
const collapsed = defineModel<boolean>('collapsed', { default: false })

const pages = useQuery(api.calendar.bookingPages.list, {})

const formOpen = ref(false)
const editing = shallowRef<HostedBookingPage>()
let opened = 0
const formKey = ref('')
function openForm(page?: HostedBookingPage) {
  opened += 1
  editing.value = page
  formKey.value = `${page?.name ?? 'new'}-${opened}`
  formOpen.value = true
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

function pageOptions(page: HostedBookingPage) {
  const on = isOn(page)
  return [
    { label: __('Copy link'), icon: Link, onClick: () => copyLink(page) },
    {
      label: __('Open page'),
      icon: ExternalLink,
      onClick: () => window.open(linkOf(page), '_blank', 'noopener'),
    },
    { label: __('Edit'), icon: Pencil, onClick: () => openForm(page) },
    on
      ? { label: __('Turn off'), icon: PowerOff, onClick: () => switchPage(page, false) }
      : { label: __('Turn on'), icon: Power, onClick: () => switchPage(page, true) },
  ]
}
</script>
