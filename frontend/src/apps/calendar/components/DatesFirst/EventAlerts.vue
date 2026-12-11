<template>
  <!-- One chip per alert: its menu changes it, its ✕ removes it, and the plus adds another. On a
       phone the chip is one target and its sheet ends with Remove, since a ✕ that small sits too
       near the label for a thumb. -->
  <div class="flex min-h-9 items-start gap-3 py-1">
    <span class="lucide-bell mt-1.5 size-4 shrink-0 text-ink-gray-5" aria-hidden="true" />
    <dt class="flex h-7 items-center whitespace-nowrap text-base text-ink-gray-7">{{ title }}</dt>
    <dd class="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-1.5">
      <span
        v-for="(item, i) in alerts"
        :key="i"
        class="flex h-7 max-w-full items-center rounded-full bg-surface-gray-2 text-base text-ink-gray-8"
      >
        <AdaptiveDropdown :options="chipOptions(i)" :title="title" align="end">
          <button
            type="button"
            class="h-7 truncate ps-3 hover:bg-surface-gray-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-3"
            :class="isMobile ? 'rounded-full pe-3' : 'rounded-s-full pe-1'"
          >
            {{ labelOf(item) }}
          </button>
        </AdaptiveDropdown>
        <button
          v-if="!isMobile"
          type="button"
          class="flex h-7 w-7 items-center justify-center rounded-e-full text-ink-gray-5 transition-colors hover:text-ink-gray-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-3"
          :aria-label="__('Remove alert')"
          @click="remove(i)"
        >
          <span class="lucide-x size-3.5" aria-hidden="true" />
        </button>
      </span>
      <!-- Pulled out so the plus, or the end of "Add", meets the chevrons in the rows above. -->
      <AdaptiveDropdown
        v-if="alerts.length < MOST"
        :options="addOptions"
        :title="title"
        align="end"
      >
        <Button
          variant="ghost"
          :icon="alerts.length ? 'lucide-plus' : undefined"
          :icon-left="alerts.length ? undefined : 'lucide-plus'"
          :label="alerts.length ? undefined : __('Add')"
          :aria-label="__('Add alert')"
          :class="alerts.length ? '-me-1.5' : '-me-2'"
        />
      </AdaptiveDropdown>
    </dd>
  </div>
  <CustomAlertDialog
    v-model:open="customizing"
    :alert="editing === null ? null : (alerts[editing] ?? defaultAlert(isAllDay, startDate))"
    :start-date="startDate"
    @save="saveCustom"
  />
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed, ref } from 'vue'

import { alertKey, alertPresets } from '@/apps/calendar/components/DatesFirst/alertPresets'
import CustomAlertDialog from '@/apps/calendar/components/DatesFirst/CustomAlertDialog.vue'
import { defaultAlert, type FormAlert } from '@/apps/calendar/utils/eventWrite'
import { formatAlertPhrase } from '@/apps/calendar/utils/format'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { useScreenSize } from '@/platform/phone-width'
import { translate as __ } from '@/platform/translation'

// Up to three alerts, each picked from a short list; "Custom…" edits one in full.
const { isAllDay, startDate } = defineProps<{ isAllDay: boolean; startDate: string }>()
const alerts = defineModel<FormAlert[]>({ required: true })

const MOST = 3
const { isMobile } = useScreenSize()

const title = computed(() => (alerts.value.length > 1 ? __('Alerts') : __('Alert')))
const presets = computed(() => alertPresets(isAllDay, startDate))
// A notification is the usual kind, so only an email alert says what it sends.
const phraseOf = (item: FormAlert) => {
  const phrase = formatAlertPhrase(item)
  const lead = `${__('Notification')} `
  if (!phrase.startsWith(lead)) return phrase
  return phrase.charAt(lead.length).toUpperCase() + phrase.slice(lead.length + 1)
}
const labelOf = (item: FormAlert) =>
  presets.value.find(([preset]) => alertKey(preset) === alertKey(item))?.[1] ?? phraseOf(item)
const free = computed(() => {
  const taken = alerts.value.map(alertKey)
  return presets.value.filter(([item]) => !taken.includes(alertKey(item)))
})

// Setting an alert to one already in the list leaves a single copy of it.
const put = (at: number, picked: FormAlert) => {
  const list = [...alerts.value]
  list[at] = picked
  alerts.value = list.filter((item, i) => i === at || alertKey(item) !== alertKey(picked))
}
// With every preset taken, adding goes straight to a custom alert.
const add = (picked = free.value[0]?.[0]) =>
  picked ? put(alerts.value.length, picked) : custom(alerts.value.length)
const remove = (at: number) => (alerts.value = alerts.value.filter((_, i) => i !== at))

const customizing = ref(false)
const editing = ref<number | null>(null)
const custom = (at: number) => {
  editing.value = at
  customizing.value = true
}
// A new custom alert starts from the usual one, so the dialog has something to edit.
const saveCustom = (picked: FormAlert) => {
  if (editing.value !== null) put(editing.value, picked)
}

// A chip's menu changes it; the plus lists what is not picked yet.
const chipOptions = (at: number) => [
  {
    group: __('Alert'),
    hideLabel: true,
    options: presets.value.map(([item, label]) => ({ label, onClick: () => put(at, item) })),
  },
  {
    group: __('More'),
    hideLabel: true,
    options: [{ label: __('Custom…'), onClick: () => custom(at) }],
  },
  ...(isMobile.value
    ? [
        {
          group: __('Remove'),
          hideLabel: true,
          options: [
            {
              label: __('Remove alert'),
              theme: 'red' as const,
              onClick: () => remove(at),
            },
          ],
        },
      ]
    : []),
]
const addOptions = computed(() => [
  {
    group: __('Alert'),
    hideLabel: true,
    options: free.value.map(([item, label]) => ({ label, onClick: () => add(item) })),
  },
  {
    group: __('More'),
    hideLabel: true,
    options: [{ label: __('Custom…'), onClick: () => custom(alerts.value.length) }],
  },
])
</script>
