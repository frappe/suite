<script setup lang="ts">
import { FormControl } from 'frappe-ui'
import { computed, useId } from 'vue'

import { translate as __ } from '@/platform/translation'

const username = defineModel<string>('username', { required: true })
const domain = defineModel<string>('domain', { required: true })
const { domains, label, description, usernamePlaceholder } = defineProps<{
  domains: readonly string[]
  label?: string
  description?: string
  usernamePlaceholder?: string
}>()
defineSlots<{
  default?: () => unknown
}>()

const AT = '@'
const labelId = useId()
const rowLabel = computed(() => label ?? __('Email address'))
const domainOptions = computed(() => domains.map((name) => ({ label: name, value: name })))
</script>

<template>
  <div role="group" :aria-labelledby="labelId" class="space-y-1.5">
    <p :id="labelId" class="text-ink-gray-6 leading-tighter text-sm">{{ rowLabel }}</p>
    <div class="flex items-center gap-2">
      <FormControl
        v-model="username"
        class="min-w-0 flex-1"
        :placeholder="usernamePlaceholder ?? __('team')"
        autocomplete="off"
        :aria-label="__('{0} username', [rowLabel])"
      />
      <span class="text-ink-gray-6 shrink-0 text-base" aria-hidden="true">{{ AT }}</span>
      <FormControl
        v-model="domain"
        type="select"
        class="min-w-0 flex-1"
        :placeholder="__('Select a domain')"
        :options="domainOptions"
        :aria-label="__('{0} domain', [rowLabel])"
      />
      <slot />
    </div>
    <p v-if="description" class="text-ink-gray-6 text-p-sm">{{ description }}</p>
  </div>
</template>
