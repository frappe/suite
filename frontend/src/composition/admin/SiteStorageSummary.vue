<script setup lang="ts">
import { Alert } from 'frappe-ui'
import { computed } from 'vue'

import type { api, OutputOf } from '@/api'
import { formatStorage, storageTone } from '@/platform/storage-format'
import { translate as __ } from '@/platform/translation'

const props = defineProps<{ report: OutputOf<typeof api.suite.storage.get> }>()

function bytes(value: number | null) {
  return value === null ? __('Unavailable') : formatStorage(value)
}

const segments = computed(() => [
  {
    label: __('Personal'),
    value: props.report.personal_drive_bytes,
    tone: storageTone.drive,
  },
  { label: __('Shared'), value: props.report.shared_drive_bytes, tone: storageTone.sharedDrive },
  ...(props.report.has_combined_storage
    ? [{ label: __('Mail'), value: props.report.mail_bytes, tone: storageTone.mail }]
    : []),
  ...(props.report.reserved_bytes
    ? [{ label: __('In progress'), value: props.report.reserved_bytes, tone: storageTone.pending }]
    : []),
])
const knownCharge = computed(() =>
  segments.value.reduce((total, segment) => total + (segment.value ?? 0), 0),
)
const scale = computed(() => Math.max(props.report.allowance_bytes ?? 0, knownCharge.value, 1))
const summary = computed(() => {
  const report = props.report
  if (report.has_combined_storage && report.combined_bytes === null) return ''
  const stored = bytes(report.has_combined_storage ? report.combined_bytes : report.drive_bytes)
  if (!report.has_combined_storage) return __('{0} used', [stored])
  if (report.allowance_bytes === null) return __('{0} used', [stored])
  if (report.allowance_bytes === 0) return __('{0} used · no limit', [stored])
  return __('{0} of {1} used', [stored, bytes(report.allowance_bytes)])
})
const alerts = computed(() => {
  const report = props.report
  if (!report.has_combined_storage) return []
  const rows: { title: string; description: string; theme: 'amber' | 'red' }[] = []
  if (report.combined_bytes === null) {
    rows.push({
      title: __('Storage usage is unavailable'),
      description: __('Uploads are temporarily paused. Your files and mail are still available.'),
      theme: 'amber',
    })
  }
  if (report.allowance_bytes === null && report.combined_bytes !== null) {
    rows.push({
      title: __('Storage limit is unavailable'),
      description: __('Uploads are temporarily paused. Your files and mail are still available.'),
      theme: 'amber',
    })
  }
  if (
    report.allowance_bytes &&
    report.combined_bytes !== null &&
    report.combined_bytes >= report.allowance_bytes * 0.9
  ) {
    const overThreshold =
      report.combined_bytes > (report.effective_allowance_bytes ?? report.allowance_bytes)
    const overQuota = report.combined_bytes > report.allowance_bytes
    rows.push({
      title: overThreshold
        ? __('Storage is full')
        : overQuota
          ? __('Storage limit reached')
          : __('Storage is almost full'),
      description: overThreshold
        ? __('Free up space to upload more files. Mail will keep working.')
        : __('Free up space to keep uploading files. Mail will keep working.'),
      theme: overThreshold ? 'red' : 'amber',
    })
  }
  return rows
})
</script>

<template>
  <section
    class="space-y-4 rounded-5 border border-outline-gray-2 p-4 sm:p-5"
    :aria-label="__('Site storage')"
  >
    <div class="flex flex-wrap items-center justify-between gap-3">
      <p v-if="summary" class="text-xl font-semibold tabular-nums tracking-tight text-ink-gray-9">
        {{ summary }}
      </p>
      <slot name="actions" />
    </div>
    <div class="space-y-3">
      <div class="flex h-2.5 overflow-hidden rounded-full bg-surface-gray-2" aria-hidden="true">
        <div
          v-for="segment in segments"
          :key="segment.label"
          :class="segment.tone"
          :style="{ width: `${((segment.value ?? 0) / scale) * 100}%` }"
        />
      </div>
      <ul class="flex flex-wrap gap-x-5 gap-y-2">
        <li
          v-for="segment in segments"
          :key="segment.label"
          class="flex items-center gap-1.5 text-p-sm text-ink-gray-6"
        >
          <span :class="segment.tone" class="size-2 shrink-0 rounded-full" aria-hidden="true" />
          {{ segment.label }}
          <span class="font-medium tabular-nums text-ink-gray-8">{{ bytes(segment.value) }}</span>
        </li>
      </ul>
    </div>
    <Alert
      v-for="alert in alerts"
      :key="alert.title"
      :title="alert.title"
      :description="alert.description"
      :theme="alert.theme"
    />
  </section>
</template>
