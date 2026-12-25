<template>
  <div class="flex flex-wrap gap-2">
    <FormControl
      v-model="status"
      :aria-label="__('Status')"
      type="select"
      :options="STATUS_OPTIONS"
      class="w-full sm:w-48"
    />
    <FormControl
      v-model="source"
      :aria-label="__('What was imported')"
      type="select"
      :options="WHAT_OPTIONS"
      class="w-full sm:w-56"
    />
  </div>
  <DashboardList
    :columns="COLUMNS"
    :rows="rows"
    row-key="name"
    :loading="imports.status === 'pending'"
    :skeleton-rows="6"
    :failure="
      imports.error
        ? { title: __('Could not load your imports'), retry: () => imports.refetch() }
        : undefined
    "
    :empty-state="{ title: __('No imports found.') }"
  >
    <template #cell="{ column, item }">
      <Badge
        v-if="column.key === 'status'"
        :theme="getTheme(String(item))"
        :label="statusLabel(String(item))"
      />
      <span
        v-else
        class="truncate text-base"
        :class="column.key === 'started' ? 'text-ink-gray-8' : 'text-ink-gray-7'"
      >
        {{ item || '—' }}
      </span>
    </template>
  </DashboardList>
  <Button
    v-if="imports.hasNext"
    class="self-center"
    :label="__('Load more')"
    :loading="imports.isFetchingNext"
    @click="imports.fetchNext()"
  />
</template>

<script setup lang="ts">
import { Badge, Button, FormControl } from 'frappe-ui'
import { computed, ref } from 'vue'

import { api, useInfiniteQuery, type InputOf } from '@/api'
import { getTheme } from '@/apps/mail/utils'
import { formatSystemDateTime } from '@/apps/mail/utils/datetime'
import {
  countedItems,
  SOURCE_OPTIONS,
  type ProviderImport,
} from '@/apps/mail/utils/providerImports'
import { DashboardList, type DashboardListColumn } from '@/platform/dashboard'
import { translate as __ } from '@/platform/translation'

import { statusLabel, statusOptions } from './statuses'

type Filters = Required<InputOf<typeof api.mail.providerImports.history>>

const STATUS_OPTIONS = statusOptions<Filters['status']>([
  'Queued',
  'In Progress',
  'Completed',
  'Failed',
  'Cancelled',
])
const WHAT_OPTIONS = [{ label: __('Everything'), value: 'All' as const }, ...SOURCE_OPTIONS]
const COLUMNS: DashboardListColumn[] = [
  { label: __('Started'), key: 'started' },
  { label: __('Status'), key: 'status' },
  { label: __('What'), key: 'what' },
  { label: __('From'), key: 'from' },
  { label: __('Result'), key: 'result', width: 2 },
]

const status = ref<Filters['status'] | 'All'>('All')
const source = ref<Filters['source'] | 'All'>('All')

const imports = useInfiniteQuery(api.mail.providerImports.history, () => ({
  status: status.value === 'All' ? undefined : status.value,
  source: source.value === 'All' ? undefined : source.value,
  start: 0,
  page_length: 100,
}))
const rows = computed(() =>
  imports.rows.map((row) => ({
    name: row.name,
    started: formatSystemDateTime(row.creation, 'MMM D, YYYY h:mm A'),
    status: row.status,
    what: SOURCE_OPTIONS.find((option) => option.value === row.source)?.label,
    from: origin(row),
    result: result(row),
  })),
)

function origin(row: ProviderImport) {
  if (row.source === 'Maildir' || row.source === 'Takeout') return __('Uploaded file')
  return row.provider === 'Other' ? row.email_address : row.provider
}

function result(row: ProviderImport) {
  if (row.status === 'Queued') return __('Waiting to start')
  if (row.status === 'In Progress') return progress(row)
  const copied = countedItems(row, 'copied')
  if (copied) return __('{0} copied', [copied])
  return row.status === 'Completed' ? __('Nothing new') : ''
}

function progress(row: ProviderImport) {
  if (row.stage !== 'Copying' || !row.messages_found) return `${row.progress}%`
  return __('{0} of {1} messages', [
    row.messages_written.toLocaleString(),
    row.messages_found.toLocaleString(),
  ])
}
</script>
