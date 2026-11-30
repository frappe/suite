<script setup lang="ts">
import { Button, Dropdown, type DropdownOption, type DropdownOptions } from 'frappe-ui'
import { computed } from 'vue'

import { useDriveDocumentActions } from '@/apps/drive'
import type { DocumentSession } from '@/apps/drive/client/session'
import type { DocumentPanel } from '@/apps/drive/client/types'
import { translate as __ } from '@/platform/translation'

import { copyLinkAction, PANEL_BUTTONS, starAction } from './header'

const props = defineProps<{
  session: DocumentSession
  panels?: readonly DocumentPanel[]
  panel?: DocumentPanel | null
  review?: DropdownOption[]
  link?: DropdownOption[]
  transfer?: DropdownOption[]
  settings?: DropdownOption[]
  file?: DropdownOption[]
  discard?: DropdownOption[]
  remove?: DropdownOption[]
  disabled?: boolean
}>()

const emit = defineEmits<{
  togglePanel: [panel: DocumentPanel]
  open: [open: boolean]
  focusBack: []
}>()

const documentActions = useDriveDocumentActions(props.session)

const options = computed<DropdownOptions>(() => {
  const panels = (props.panels ?? []).map((name) => ({
    label: __(PANEL_BUTTONS[name].label),
    icon: PANEL_BUTTONS[name].icon,
    selected: props.panel === name,
    onClick: () => emit('togglePanel', name),
  }))
  const { file, remove } = documentActions.value
  return [
    { group: __('Comments and versions'), options: [...panels, ...(props.review ?? [])] },
    {
      group: __('Share and export'),
      options: [...(props.link ?? [copyLinkAction()]), ...(props.transfer ?? [])],
    },
    {
      group: __('File'),
      options: [
        ...(props.settings ?? []),
        ...(props.file ?? [...starAction(props.session), ...file]),
      ],
    },
    { group: __('Remove'), options: [...(props.discard ?? []), ...(props.remove ?? remove)] },
  ].map((group) => ({ ...group, hideLabel: true }))
})
</script>

<template>
  <Dropdown :options="options" align="end" @update:open="emit('open', $event)">
    <Button
      variant="ghost"
      icon="lucide-ellipsis"
      :tooltip="__('More actions')"
      :aria-label="__('More actions')"
      :disabled="disabled"
      @focus="emit('focusBack')"
    />
  </Dropdown>
</template>
