<template>
  <div class="flex h-screen flex-col text-ink-gray-8">
    <header class="flex items-center border-b px-5 py-2.5">
      <Breadcrumbs :items="[{ label: __('Imports and exports') }]" />
    </header>
    <Tabs
      v-model="tab"
      :tabs="TABS"
      class="[&>[data-slot=tab-list]]:px-5 [&>[data-slot=tab-list]]:py-1.5"
    >
      <template #tab-panel>
        <div class="m-5 flex flex-1 flex-col space-y-5 overflow-y-auto">
          <ImportHistory v-if="tab === 'import'" />
          <ExportHistory v-else v-model:kind="kind" />
        </div>
      </template>
    </Tabs>
  </div>
</template>

<script setup lang="ts">
import { Breadcrumbs, Tabs } from 'frappe-ui'
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import ExportHistory from '@/apps/mail/components/ImportsExports/ExportHistory.vue'
import ImportHistory from '@/apps/mail/components/ImportsExports/ImportHistory.vue'
import { isExchangeKind, type ExchangeKind } from '@/apps/mail/utils/exchangeKinds'
import { translate as __ } from '@/platform/translation'

type Tab = 'import' | 'export'

const TABS = [
  { value: 'import', label: __('Import'), iconLeft: 'lucide-download' },
  { value: 'export', label: __('Export'), iconLeft: 'lucide-upload' },
]

const route = useRoute()
const router = useRouter()

const tab = computed<Tab>({
  get: () => (route.query.tab === 'export' ? 'export' : 'import'),
  set: (value) => void router.replace({ query: { tab: value } }),
})
const kind = computed<ExchangeKind | 'all'>({
  get: () => (isExchangeKind(route.query.kind) ? route.query.kind : 'all'),
  set: (value) =>
    void router.replace({
      query: value === 'all' ? { tab: 'export' } : { tab: 'export', kind: value },
    }),
})
</script>
