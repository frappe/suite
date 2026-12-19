<template>
  <div role="region" :aria-label="__('Unknown sender')">
    <div class="bg-surface-gray-1 flex items-center gap-3 rounded-6 px-3 py-2">
      <div class="flex min-w-0 flex-1 items-start gap-3">
        <span
          class="lucide-user-round-search text-ink-gray-5 mt-0.5 size-4 shrink-0"
          aria-hidden="true"
        />
        <div
          class="text-p-sm text-ink-gray-8 min-w-0 flex-1 [overflow-wrap:anywhere]"
          :title="emails"
        >
          {{ __('Do you want mail from') }}
          <template v-if="senders.length === 1">
            <span class="!font-medium">{{ senders[0].email }}</span
            >?
          </template>
          <template v-else-if="senders.length === 2">
            <span class="!font-medium">{{ nameOf(senders[0]) }}</span>
            {{ __('and') }}
            <span class="!font-medium">{{ nameOf(senders[1]) }}</span
            >?
          </template>
          <template v-else>
            <span class="!font-medium">{{ nameOf(senders[0]) }}</span>
            {{ __('and {0} others', [String(senders.length - 1)]) }}?
          </template>
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <Button variant="outline" :label="__('No')" @click="emit('deny')" />
        <div class="flex items-center">
          <Button
            variant="solid"
            :class="{ '!rounded-r-none': moreAnswers.length }"
            :label="__('Yes')"
            @click="emit('allow')"
          />
          <Dropdown v-if="moreAnswers.length" :options="moreAnswers" align="end">
            <Button
              variant="solid"
              class="!rounded-l-none border-l border-white/20 !px-1.5 dark:border-black/20"
              :aria-label="__('More ways to say yes')"
            >
              <template #icon
                ><span class="lucide-chevron-down size-4" aria-hidden="true"
              /></template>
            </Button>
          </Dropdown>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button, Dropdown } from 'frappe-ui'
import { computed } from 'vue'

type Sender = { email: string; name?: string }

const { senders, domains = [] } = defineProps<{ senders: Sender[]; domains?: string[] }>()
const emit = defineEmits<{
  allow: []
  allowOne: [email: string]
  allowDomain: [domain: string]
  deny: []
}>()

const nameOf = (sender: Sender) => sender.name || sender.email
const emails = computed(() => senders.map((sender) => sender.email).join(', '))

const moreAnswers = computed(() =>
  [
    senders.length > 1
      ? senders.map((sender) => ({
          label: __('Yes to {0} only', [nameOf(sender)]),
          onClick: () => emit('allowOne', sender.email),
        }))
      : [],
    domains.map((domain) => ({
      label: __('Mark {0} as trusted', [domain.slice(1)]),
      onClick: () => emit('allowDomain', domain),
    })),
  ].flatMap((options) => (options.length ? [{ group: '', options: options }] : [])),
)
</script>
