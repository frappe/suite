<template>
  <template v-if="pages.data">
    <template v-if="isMobile">
      <div class="text-ink-gray-5 relative px-3 pb-1 pt-3 text-sm">
        {{ __('Booking pages') }}
        <button
          v-if="pages.data.length"
          type="button"
          class="text-ink-gray-5 absolute right-2 top-3 flex size-4 items-center justify-center after:absolute after:-inset-3"
          :aria-label="__('New booking page')"
          @click="openForm()"
        >
          <span class="lucide-plus size-3.5" aria-hidden="true" />
        </button>
      </div>
      <div class="flex flex-col gap-0.5">
        <button
          v-if="!pages.data.length"
          type="button"
          class="flex w-full items-center gap-3 rounded-6 px-3 py-2.5 text-base text-ink-gray-8 active:bg-surface-gray-1"
          @click="openForm()"
        >
          <span class="grid size-[18px] shrink-0 place-items-center">
            <span class="lucide-plus text-ink-gray-6 size-4" aria-hidden="true" />
          </span>
          <span class="flex-1 truncate text-left">{{ __('New booking page') }}</span>
        </button>
        <AdaptiveDropdown
          v-for="page in pages.data"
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
        </AdaptiveDropdown>
      </div>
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
          :on-click="() => openForm(page)"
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
  </template>
</template>

<script setup lang="ts">
import { Button, SidebarItem, SidebarSection, Tooltip } from 'frappe-ui'
import { Ellipsis } from 'lucide-vue-next'

import { openBookingPageForm as openForm } from '@/apps/calendar/composables/bookingPageForm'
import { useBookingPages } from '@/apps/calendar/composables/bookingPages'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { translate as __ } from '@/platform/translation'

const { isMobile } = defineProps<{ isMobile: boolean }>()
const collapsed = defineModel<boolean>('collapsed', { default: false })

const { pages, isOn, pageOptions } = useBookingPages()
</script>
