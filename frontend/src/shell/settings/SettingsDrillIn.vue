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
              <ChevronLeft class="text-ink-gray-6 size-5" />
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
import { Button } from 'frappe-ui'
import { ChevronLeft } from 'lucide-vue-next'
import { DialogContent, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { nextTick, onBeforeUnmount, onMounted, provide, shallowRef, watch } from 'vue'

import { slideChange } from '@/platform/page-slide'
import { settingsPageShown } from '@/platform/settings'
import { settingsPartEntries } from '@/platform/settings/partPage'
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

type Level = 'list' | 'tab'
interface EntryState {
  suiteSettings?: Level
  suiteSettingsTab?: string
  suiteSettingsOpen?: string
}

const page = shallowRef<SettingsTab | null>(null)
let depth = 0
let openId = ''
let pendingTab: string | undefined
let openedAtTab = false

function findTab(id: string | undefined): SettingsTab | undefined {
  return props.groups.flatMap((group) => group.tabs).find((tab) => tab.id === id)
}

function push(state: EntryState) {
  history.pushState(
    {
      ...(history.state && typeof history.state === 'object' ? history.state : null),
      ...state,
      suiteSettingsOpen: openId,
    },
    '',
  )
  depth += 1
}

function openTab(tab: SettingsTab) {
  page.value = tab
  push({ suiteSettings: 'tab', suiteSettingsTab: tab.id })
}

function openPending() {
  const tab = findTab(pendingTab)
  if (!tab) return
  pendingTab = undefined
  openTab(tab)
}

function back() {
  if (depth > 0) history.back()
  else open.value = false
}

function onPopState(event: PopStateEvent) {
  if (!open.value) return
  const state: unknown = event.state
  if (!state || typeof state !== 'object') {
    depth = 0
    page.value = null
    open.value = false
    return
  }
  const suiteSettingsOpen = 'suiteSettingsOpen' in state ? state.suiteSettingsOpen : undefined
  const suiteSettings = 'suiteSettings' in state ? state.suiteSettings : undefined
  const suiteSettingsTab =
    'suiteSettingsTab' in state && typeof state.suiteSettingsTab === 'string'
      ? state.suiteSettingsTab
      : undefined
  if (suiteSettingsOpen === openId && suiteSettings === 'tab') {
    depth = 2
    page.value = findTab(suiteSettingsTab) ?? null
  } else if (suiteSettingsOpen === openId && suiteSettings === 'list') {
    depth = 1
    if (openedAtTab)
      void slideChange('back', () => {
        page.value = null
        open.value = false
      })
    else
      void slideChange('back', () => {
        page.value = null
      })
  } else {
    depth = 0
    page.value = null
    open.value = false
  }
}

watch(
  open,
  (isOpen) => {
    if (isOpen) {
      if (depth > 0) return
      openId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
      push({ suiteSettings: 'list' })
      pendingTab = props.tab
      openedAtTab = !!props.tab
      openPending()
    } else {
      page.value = null
      pendingTab = undefined
      openedAtTab = false
      const steps = depth + settingsPartEntries()
      if (steps > 0) history.go(-steps)
      depth = 0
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

onMounted(() => {
  window.addEventListener('popstate', onPopState)
  if (page.value) settingsPageShown()
})
onBeforeUnmount(() => window.removeEventListener('popstate', onPopState))
</script>
