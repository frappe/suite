<template>
  <div class="flex flex-wrap gap-2">
    <FormControl
      v-model="status"
      :aria-label="__('Status')"
      type="select"
      :options="STATUS_OPTIONS"
      class="w-full sm:w-48"
    />
  </div>
  <DashboardList
    :columns="COLUMNS"
    :rows="rows"
    row-key="name"
    :loading="exports.status === 'pending'"
    :skeleton-rows="6"
    :failure="
      exports.error
        ? { title: __('Could not load your exports'), retry: () => exports.refetch() }
        : undefined
    "
    :empty-state="{ title: __('No exports found.') }"
  >
    <template #cell="{ column, row, item }">
      <Badge
        v-if="column.key === 'status'"
        :theme="getTheme(row.status)"
        :label="statusLabel(row.status)"
      />
      <a
        v-else-if="column.key === 'download' && row.download"
        class="text-base text-ink-blue-link hover:underline"
        :href="row.download"
        download
      >
        {{ __('Download') }}
      </a>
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
    v-if="exports.hasNext"
    class="self-center"
    :label="__('Load more')"
    :loading="exports.isFetchingNext"
    @click="exports.fetchNext()"
  />
</template>

<script setup lang="ts">
import { Badge, Button, FormControl } from 'frappe-ui'
import { computed, onScopeDispose, ref } from 'vue'

import { api, useInfiniteQuery, type InputOf } from '@/api'
import { useMailSocket } from '@/apps/mail/socket'
import { userStore } from '@/apps/mail/stores/user'
import { getTheme } from '@/apps/mail/utils'
import {
  describeContents,
  describeDownload,
  describeResult,
  getDownloadUrl,
} from '@/apps/mail/utils/accountExports'
import { formatSystemDateTime } from '@/apps/mail/utils/datetime'
import { accountName } from '@/apps/mail/utils/providerImports'
import { DashboardList, type DashboardListColumn } from '@/platform/dashboard'
import { translate as __ } from '@/platform/translation'

import { statusLabel, statusOptions } from './statuses'

type Filters = Required<InputOf<typeof api.mail.accountExports.history>>

const STATUS_OPTIONS = statusOptions<Filters['status']>([
  'Queued',
  'In Progress',
  'Completed',
  'Failed',
  'Cancelled',
])
const COLUMNS: DashboardListColumn[] = [
  { label: __('Started'), key: 'started' },
  { label: __('Status'), key: 'status' },
  { label: __('Account'), key: 'account' },
  { label: __('What'), key: 'what', width: 2 },
  { label: __('Result'), key: 'result', width: 2 },
  { label: __('File'), key: 'file' },
  { label: __('Download'), key: 'download' },
]

const status = ref<Filters['status'] | 'All'>('All')

const exports = useInfiniteQuery(api.mail.accountExports.history, () => ({
  status: status.value === 'All' ? undefined : status.value,
  start: 0,
  page_length: 100,
}))
const store = userStore()
const socket = useMailSocket()
const refresh = () =>
  void exports
    .refreshFirst?.(
      (row) => row.name,
      (row, last) => row.creation < last.creation,
    )
    .catch(() => {})
socket.on('account_export_updated', refresh)
onScopeDispose(() => socket.off('account_export_updated', refresh))

const rows = computed(() =>
  exports.rows.map((row) => ({
    name: row.name,
    started: formatSystemDateTime(row.creation, 'MMM D, YYYY h:mm A'),
    status: row.status,
    account: accountName(store.userResource.data?.accounts, row.account),
    what: describeContents(row),
    result: describeResult(row),
    file: describeDownload(row),
    download: row.is_downloadable ? getDownloadUrl(row.name) : '',
  })),
)
</script>
