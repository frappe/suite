<template>
  <DialogRoot :open="open" @update:open="(value) => !value && back()">
    <DialogPortal>
      <DialogContent
        class="fixed inset-0 z-40 flex flex-col bg-surface-base pt-[env(safe-area-inset-top)] outline-none"
        :aria-describedby="undefined"
        @escape-key-down.prevent="back"
        @pointer-down-outside.prevent
        @focus-outside.prevent
      >
        <div :class="BAR">
          <Button
            variant="ghost"
            size="lg"
            class="touch-target !rounded-full"
            :aria-label="__('Close settings')"
            @click="back"
          >
            <template #icon>
              <span class="lucide-chevron-left text-ink-gray-6 size-5" aria-hidden="true" />
            </template>
          </Button>
          <DialogTitle :class="TITLE">{{ __('Settings') }}</DialogTitle>
        </div>

        <div
          class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3"
          :inert="page ? true : undefined"
        >
          <SettingsList
            :groups="groups"
            @open="(tab) => slideChange('forward', () => openTab(tab))"
          />
        </div>

        <SettingsPhonePage :open="!!page" :title="page?.label() ?? ''" @back="back">
          <template #actions>
            <div :id="SETTINGS_PAGE_ACTIONS_ID" class="flex items-center gap-2" />
          </template>
          <SettingsTabBody v-if="page" :tab="page" />
        </SettingsPhonePage>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<script setup lang="ts">
import { Button, useDismissOnBack } from 'frappe-ui'
import { DialogContent, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { nextTick, onMounted, provide, ref, shallowRef, watch } from 'vue'

import { slideChange } from '@/platform/page-slide'
import { settingsPageShown } from '@/platform/settings'
import SettingsPhonePage from '@/platform/settings/SettingsPhonePage.vue'
import { translate as __ } from '@/platform/translation'
import {
  SETTINGS_PAGE_ACTIONS_ID,
  SETTINGS_PHONE_PAGE,
  type SettingsTab,
  type VisibleSettingsGroup,
} from '@/shell/settings/settings'
import SettingsList from '@/shell/settings/SettingsList.vue'
import SettingsTabBody from '@/shell/settings/SettingsTabBody.vue'

const props = defineProps<{
  groups: readonly VisibleSettingsGroup[]
  tab?: string
}>()
const open = defineModel<boolean>('open', { default: false })

provide(SETTINGS_PHONE_PAGE, true)

const BAR = 'flex h-14 shrink-0 items-center gap-1 px-1'
const TITLE = 'text-ink-gray-8 min-w-0 flex-1 truncate text-3xl !font-semibold tracking-[-0.01em]'

const page = shallowRef<SettingsTab | null>(null)
const tabEntered = ref(false)
let pendingTab: string | undefined
let openedAtTab = false

function findTab(id: string | undefined): SettingsTab | undefined {
  return props.groups.flatMap((group) => group.tabs).find((tab) => tab.id === id)
}

function openTab(tab: SettingsTab) {
  page.value = tab
  tabEntered.value = true
}

function openPending() {
  const tab = findTab(pendingTab)
  if (!tab) return
  pendingTab = undefined
  openTab(tab)
}

function back() {
  if (!tabEntered.value) {
    open.value = false
    return
  }
  tabEntered.value = false
  const leaves = openedAtTab
  void slideChange('back', () => {
    page.value = null
    if (leaves) open.value = false
  })
}

useDismissOnBack(open, () => {
  open.value = false
})
useDismissOnBack(tabEntered, back)

watch(
  open,
  (isOpen) => {
    if (isOpen) {
      pendingTab = props.tab
      openedAtTab = !!props.tab
      openPending()
    } else {
      page.value = null
      tabEntered.value = false
      pendingTab = undefined
      openedAtTab = false
    }
  },
  { immediate: true },
)

watch(
  () => props.groups,
  () => {
    if (open.value && pendingTab) openPending()
  },
)

watch(page, (shown) => shown && void nextTick(settingsPageShown), { flush: 'post' })

onMounted(() => page.value && settingsPageShown())
</script>
