<template>
  <div class="flex items-center justify-between gap-2 border-b px-3 py-2 sm:px-5">
    <TabButtons
      :model-value="filters.undoStatus"
      :options="STATUS_TABS"
      @update:model-value="patchStatus"
    />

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
            :model-value="filters.identityId"
            type="select"
            :label="__('Identity')"
            :options="identityOptions"
            @update:model-value="patch('identityId', $event)"
          />
          <FormControl
            :model-value="filters.emailId"
            :label="__('Email ID')"
            @update:model-value="patch('emailId', $event)"
          />
          <FormControl
            :model-value="filters.threadId"
            :label="__('Thread ID')"
            @update:model-value="patch('threadId', $event)"
          />
          <div class="grid grid-cols-2 gap-2">
            <FormControl
              :model-value="filters.after"
              type="date"
              :label="__('After')"
              @update:model-value="patch('after', $event)"
            />
            <FormControl
              :model-value="filters.before"
              type="date"
              :label="__('Before')"
              @update:model-value="patch('before', $event)"
            />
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
const emit = defineEmits<{
  patch: [changes: Partial<SubmissionFilters>]
}>()

const patch = <K extends keyof SubmissionFilters>(key: K, value: SubmissionFilters[K]) => {
  emit('patch', { [key]: value })
}

const patchStatus = (status: string | number) => {
  if (status === 'pending' || status === 'final' || status === 'canceled')
    patch('undoStatus', status)
}

const store = userStore()

const STATUS_TABS = [
  { label: __('Pending'), value: 'pending' },
  { label: __('Final'), value: 'final' },
  { label: __('Canceled'), value: 'canceled' },
]

const identityOptions = computed(() => [
  { label: __('All identities'), value: '' },
  ...(store.identities.data || []).map((identity) => ({
    label: identity.email,
    value: identity.id,
  })),
])

const activeCount = computed(() => activeSubmissionFilterCount(filters))

const clear = () => emit('patch', { ...emptySubmissionFilters(), undoStatus: filters.undoStatus })
</script>
