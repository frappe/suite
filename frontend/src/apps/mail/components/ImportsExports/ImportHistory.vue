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
    :loading="imports.status === 'pending' || options.status === 'pending'"
    :skeleton-rows="6"
    :failure="
      imports.error || options.error
        ? { title: __('Could not load your imports'), retry: () => retry() }
        : undefined
    "
    :empty-state="{ title: __('No imports found.') }"
  >
    <template #cell="{ column, row, item }">
      <Badge
        v-if="column.key === 'status'"
        :theme="getTheme(row.status)"
        :label="statusLabel(row.status)"
      />
      <span
        v-else
        class="truncate text-base"
        :class="column.key === 'started' ? 'text-ink-gray-8' : 'text-ink-gray-7'"
        :title="item ? String(item) : undefined"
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
import { computed, onScopeDispose, ref } from 'vue'

import { api, useInfiniteQuery, useQuery, type InputOf } from '@/api'
import { useMailSocket } from '@/apps/mail/socket'
import { userStore } from '@/apps/mail/stores/user'
import { getTheme } from '@/apps/mail/utils'
import { formatSystemDateTime } from '@/apps/mail/utils/datetime'
import {
  accountName,
  describeResult,
  importOrigin,
  SOURCE_OPTIONS,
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
  { label: __('Into'), key: 'into' },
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
const store = userStore()
const options = useQuery(api.mail.providerImports.list, () =>
  store.accountId ? { account: store.accountId } : false,
)
const socket = useMailSocket()
const refresh = () =>
  void imports
    .refreshFirst?.(
      (row) => row.name,
      (row, last) => row.creation < last.creation,
    )
    .catch(() => {})
socket.on('provider_import_updated', refresh)
onScopeDispose(() => socket.off('provider_import_updated', refresh))

const rows = computed(() => {
  const sources = options.data?.sources
  if (!sources) return []
  return imports.rows.map((row) => ({
    name: row.name,
    started: formatSystemDateTime(row.creation, 'MMM D, YYYY h:mm A'),
    status: row.status,
    what: SOURCE_OPTIONS.find((option) => option.value === row.source)?.label,
    from: importOrigin(row, sources),
    into: accountName(store.userResource.data?.accounts, row.account),
    result: describeResult(row, sources),
  }))
})

function retry() {
  return Promise.all([imports.refetch(), options.refetch()])
}
</script>
