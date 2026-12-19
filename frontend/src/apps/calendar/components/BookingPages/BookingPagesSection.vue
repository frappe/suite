<template>
  <template v-if="pages.data">
    <template v-if="isMobile">
      <template v-if="pages.data.length">
        <div class="text-ink-gray-5 px-3 pb-1 pt-3 text-sm">{{ __('Booking pages') }}</div>
        <div class="flex flex-col gap-0.5">
          <button
            v-for="page in pages.data"
            :key="page.name"
            type="button"
            class="flex w-full items-center gap-3 rounded-6 px-3 py-2.5 text-base text-ink-gray-8 active:bg-surface-gray-1"
            @click="showPage(page)"
          >
            <span class="grid size-[18px] shrink-0 place-items-center">
              <span
                class="lucide-calendar-clock size-4"
                :class="isOn(page) ? 'text-ink-gray-6' : 'text-ink-gray-4'"
                aria-hidden="true"
              />
            </span>
            <span class="flex-1 truncate text-left" :class="!isOn(page) && 'text-ink-gray-4'">
              {{ page.title }}
            </span>
            <span v-if="!isOn(page)" class="text-ink-gray-4 shrink-0 text-sm">{{ __('Off') }}</span>
          </button>
        </div>
        <BookingPageDetails v-model:open="showingPage" :page="shownPage" />
      </template>
    </template>

    <div v-else class="relative mt-4">
      <Tooltip v-if="pages.data.length" :text="__('New booking page')">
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
        :label="__('Booking pages')"
        :collapsible="!!pages.data.length"
        :collapsed="collapsed && !!pages.data.length"
        class="!mt-0"
        @update:collapsed="(value) => (collapsed = !!value)"
      >
        <SidebarItem
          v-if="!pages.data.length"
          :label="__('New booking page')"
          :on-click="() => openForm()"
        >
          <template #prefix>
            <span class="grid size-4 place-items-center">
              <span class="lucide-plus text-ink-gray-6 size-4" aria-hidden="true" />
            </span>
          </template>
          <span class="truncate text-sm">{{ __('New booking page') }}</span>
        </SidebarItem>
        <SidebarItem
          v-for="page in pages.data"
          :key="page.name"
          :label="page.title"
          :on-click="() => openBookingList(page)"
          class="relative"
        >
          <template #prefix>
            <span class="grid size-4 place-items-center">
              <span
                class="lucide-calendar-clock size-4"
                :class="isOn(page) ? 'text-ink-gray-6' : 'text-ink-gray-4'"
                aria-hidden="true"
              />
            </span>
          </template>
          <span class="truncate text-sm" :class="!isOn(page) && 'text-ink-gray-4'">
            {{ page.title }}
          </span>
          <template #suffix>
            <span
              v-if="!isOn(page)"
              class="text-ink-gray-4 pointer-events-none absolute inset-y-0 right-2 flex items-center text-sm group-focus-within/sidebar-item:opacity-0 group-hover/sidebar-item:opacity-0 group-has-[button[data-state=open]]/sidebar-item:opacity-0 [@media(hover:none)]:static [@media(hover:none)]:me-1"
            >
              {{ __('Off') }}
            </span>
            <AdaptiveDropdown :options="pageOptions(page)" :title="page.title">
              <Button
                variant="ghost"
                class="[&:not([data-state=open])]:!bg-transparent data-[state=open]:!bg-surface-gray-3"
                :aria-label="__('More for {0}', [page.title])"
                @click.stop
              >
                <template #icon>
                  <span
                    class="lucide-ellipsis size-4 text-ink-gray-6 opacity-0 group-hover/sidebar-item:opacity-100 group-focus-within/sidebar-item:opacity-100 group-has-[button[data-state=open]]/sidebar-item:opacity-100 [@media(hover:none)]:opacity-100"
                    aria-hidden="true"
                  />
                </template>
              </Button>
            </AdaptiveDropdown>
          </template>
        </SidebarItem>
      </SidebarSection>
    </div>
  </template>
</template>

<script setup lang="ts">
import { Button, SidebarItem, SidebarSection, Tooltip } from 'frappe-ui'
import { ref } from 'vue'

import BookingPageDetails from '@/apps/calendar/components/BookingPages/BookingPageDetails.vue'
import { openBookingList } from '@/apps/calendar/composables/bookingList'
import { openBookingPageForm as openForm } from '@/apps/calendar/composables/bookingPageForm'
import { useBookingPages } from '@/apps/calendar/composables/bookingPages'
import type { HostedBookingPage } from '@/apps/calendar/utils/bookingPage'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { translate as __ } from '@/platform/translation'

const { isMobile } = defineProps<{ isMobile: boolean }>()
const collapsed = defineModel<boolean>('collapsed', { default: false })

const { pages, isOn, pageOptions } = useBookingPages()
const shownPage = ref<HostedBookingPage>()
const showingPage = ref(false)
function showPage(page: HostedBookingPage) {
  shownPage.value = page
  showingPage.value = true
}
</script>
