<template>
  <SettingsRow :title :description>
    <Button :label="action" :aria-label="actionName" @click="open" />
  </SettingsRow>
  <Teleport v-if="onPhonePage" :to="pageEl ?? 'body'" :disabled="!pageEl">
    <SettingsPhonePage :open="part.shown.value" :title="partTitle" @back="part.close">
      <template #actions>
        <span ref="bar" class="contents" />
      </template>
      <div class="px-4 pt-2">
        <slot :close />
        <div ref="actions" class="mt-10 flex flex-col gap-2 pb-4 empty:hidden *:w-full" />
      </div>
    </SettingsPhonePage>
  </Teleport>
  <Dialog v-else v-model:open="isOpen" :title="partTitle" :size>
    <template #title>
      <div class="flex items-center justify-between gap-2">
        <h3 class="text-2xl-semibold text-ink-gray-8 leading-6">{{ partTitle }}</h3>
        <span ref="bar" class="contents" />
      </div>
    </template>
    <slot :close />
    <div ref="actions" class="mt-10 flex justify-end gap-2 pb-1 empty:hidden" />
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog, SettingsRow, type DialogSize } from 'frappe-ui'
import { computed, inject, provide, ref, useTemplateRef } from 'vue'

import {
  onSettingsSectionAsked,
  SETTINGS_DIALOG_ACTIONS_KEY,
  SETTINGS_PART_BAR_KEY,
  SETTINGS_PHONE_PAGE_EL,
  type SettingsSectionKey,
} from '@/platform/settings'
import { useSettingsPartPage } from '@/platform/settings/partPage'
import SettingsPhonePage from '@/platform/settings/SettingsPhonePage.vue'
import { translate as __ } from '@/platform/translation'

interface Props {
  title: string
  partTitle?: string
  description?: string
  action: string
  size?: DialogSize
  section?: SettingsSectionKey
}
const props = defineProps<Props>()
defineSlots<{ default?: (scope: { close: () => void }) => unknown }>()

const onPhonePage = inject('app-settings-mobile-page', false)
const pageEl = inject(SETTINGS_PHONE_PAGE_EL, null)

const partTitle = computed(() => props.partTitle ?? props.title)
const actionName = computed(() => __('{0}: {1}', [props.action, props.title]))

provide(SETTINGS_DIALOG_ACTIONS_KEY, useTemplateRef<HTMLElement>('actions'))
provide(SETTINGS_PART_BAR_KEY, useTemplateRef<HTMLElement>('bar'))

const isOpen = ref(false)
const part = useSettingsPartPage()
function open() {
  if (onPhonePage) part.open()
  else isOpen.value = true
}

function close() {
  if (onPhonePage) part.close()
  else isOpen.value = false
}

onSettingsSectionAsked(() => props.section, open)
</script>
