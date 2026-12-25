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
      v-model="kind"
      :aria-label="__('Kind')"
      type="select"
      :options="KIND_OPTIONS"
      class="w-full sm:w-48"
    />
  </div>
  <DashboardList
    :columns="COLUMNS"
    :rows="rows"
    row-key="key"
    :loading="exports.status === 'pending'"
    :skeleton-rows="6"
    :row-route="(row) => row.route"
    :failure="
      exports.error
        ? { title: __('Could not load your exports'), retry: () => exports.refetch() }
        : undefined
    "
    :empty-state="{ title: __('No exports found.') }"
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
import { computed, ref } from 'vue'

import { api, useInfiniteQuery, type InputOf, type OutputOf } from '@/api'
import { getTheme } from '@/apps/mail/utils'
import { formatSystemDateTime } from '@/apps/mail/utils/datetime'
import {
  EXCHANGE_KIND_NAMES,
  EXCHANGE_KINDS,
  type ExchangeKind,
} from '@/apps/mail/utils/exchangeKinds'
import { DashboardList, type DashboardListColumn } from '@/platform/dashboard'
import { translate as __ } from '@/platform/translation'

import { statusLabel, statusOptions } from './statuses'

const kind = defineModel<ExchangeKind | 'all'>('kind', { required: true })

type Status = Required<InputOf<typeof api.mail.exchanges.list>>['status']
type Doctype = OutputOf<typeof api.mail.exchanges.list>['items'][number]['doctype']

const KIND_OF: Record<Doctype, ExchangeKind> = {
  'Mail Exchange': 'mail',
  'Contacts Exchange': 'contacts',
  'Calendar Exchange': 'calendar',
}

const STATUS_OPTIONS = statusOptions<Status>([
  'Draft',
  'Queued',
  'In Progress',
  'Completed',
  'Failed',
  'Cancelled',
])
const KIND_OPTIONS = [
  { label: __('All kinds'), value: 'all' },
  ...EXCHANGE_KIND_NAMES.map((name) => ({ label: EXCHANGE_KINDS[name].label(), value: name })),
]
const COLUMNS: DashboardListColumn[] = [
  { label: __('Started'), key: 'started' },
  { label: __('Status'), key: 'status' },
  { label: __('Kind'), key: 'kind' },
  { label: __('Format'), key: 'export_format' },
  { label: __('Archive type'), key: 'export_archive_type' },
]

const status = ref<Status | 'All'>('All')

const exports = useInfiniteQuery(api.mail.exchanges.list, () => ({
  doctype: kind.value === 'all' ? undefined : EXCHANGE_KINDS[kind.value].doctype,
  status: status.value === 'All' ? undefined : status.value,
  start: 0,
  page_length: 100,
}))
const rows = computed(() =>
  exports.rows.map((row) => {
    const of = EXCHANGE_KINDS[KIND_OF[row.doctype]]
    return {
      key: `${row.doctype}/${row.name}`,
      started: row.started_at ? formatSystemDateTime(row.started_at, 'MMM D, YYYY h:mm A') : '',
      status: row.status,
      kind: of.label(),
      export_format: row.export_format,
      export_archive_type: row.export_archive_type,
      route: { name: of.detailRoute, params: { id: row.name } },
    }
  }),
)
</script>
