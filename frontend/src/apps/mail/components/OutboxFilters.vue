<template>
  <div class="flex items-center justify-between gap-2 border-b px-3 py-2 sm:px-5">
    <TabButtons v-model="filters.undoStatus" :options="STATUS_TABS" />

    <Popover side="bottom" align="end">
      <template #trigger>
        <Button :label="__('Filter')">
          <template #prefix
            ><span class="lucide-list-filter h-4 w-4" aria-hidden="true"
          /></template>
          <template v-if="activeCount" #suffix>
            <Badge :label="String(activeCount)" theme="gray" />
          </template>
        </Button>
      </template>
      <template #default>
        <div class="flex w-72 flex-col gap-3 p-4">
          <FormControl
            v-model="filters.identityId"
            type="select"
            :label="__('Identity')"
            :options="identityOptions"
          />
          <FormControl v-model="filters.emailId" :label="__('Email ID')" />
          <FormControl v-model="filters.threadId" :label="__('Thread ID')" />
          <div class="grid grid-cols-2 gap-2">
            <FormControl v-model="filters.after" type="date" :label="__('After')" />
            <FormControl v-model="filters.before" type="date" :label="__('Before')" />
          </div>
          <Button
            v-if="activeCount"
            class="self-end"
            variant="ghost"
            :label="__('Clear filters')"
            @click="clear"
          />
        </div>
      </template>
    </Popover>
  </div>
</template>

<script setup lang="ts">
import { Badge, Button, FormControl, Popover, TabButtons } from 'frappe-ui'
import { computed } from 'vue'

import { userStore } from '@/apps/mail/stores/user'
import {
  activeSubmissionFilterCount,
  emptySubmissionFilters,
  type SubmissionFilters,
} from '@/apps/mail/utils/submission'

const { filters } = defineProps<{ filters: SubmissionFilters }>()

const store = userStore()

const STATUS_TABS = [
  { label: __('Pending'), value: 'pending' },
  { label: __('Final'), value: 'final' },
  { label: __('Cancelled'), value: 'canceled' },
]

const identityOptions = computed(() => [
  { label: __('All identities'), value: '' },
  ...(store.identities.data || []).map((identity) => ({
    label: identity.email,
    value: identity.id,
  })),
])

const activeCount = computed(() => activeSubmissionFilterCount(filters))

const clear = () =>
  Object.assign(filters, { ...emptySubmissionFilters(), undoStatus: filters.undoStatus })
</script>
