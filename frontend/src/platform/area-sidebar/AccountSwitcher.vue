<template>
  <SidebarSection class="isolate !mt-0">
    <Dropdown v-if="options.length" :options="options" :match-trigger-width="true">
      <SidebarItem :label="label" class="touch-target-row">
        <template #prefix>
          <AccountMark :name="mark" :class="MARK_IN_ICON_COLUMN" />
        </template>
        <template #suffix>
          <span class="lucide-chevrons-up-down mr-2 size-3.5 text-ink-gray-5" aria-hidden="true" />
        </template>
      </SidebarItem>
    </Dropdown>
    <SidebarItem v-else :label="label" class="touch-target-row">
      <template #prefix>
        <AccountMark :name="mark" :class="MARK_IN_ICON_COLUMN" />
      </template>
    </SidebarItem>
  </SidebarSection>
</template>

<script setup lang="ts">
import { Dropdown, SidebarItem, SidebarSection } from 'frappe-ui'
import { computed } from 'vue'

import AccountMark from './AccountMark.vue'
import {
  accountSubmenu,
  type Account,
  type AccountUnread,
  type AllAccountsOption,
} from './accountSubmenu'

const props = withDefaults(
  defineProps<{
    accounts: Account[] | undefined
    activeId: string | undefined
    label: string
    all?: AllAccountsOption
    unread?: AccountUnread
    fixed?: boolean
  }>(),
  { all: undefined, unread: undefined, fixed: false },
)

const emit = defineEmits<{ select: [accountId: string] }>()

const MARK_IN_ICON_COLUMN = '-mx-0.5'

const mark = computed(() => {
  if (props.all?.active && !props.fixed) return null
  return props.accounts?.find((account) => account.id === props.activeId)?._name ?? props.label
})

const options = computed(() =>
  !props.fixed && (props.accounts?.length ?? 0) > 1
    ? accountSubmenu(
        props.accounts,
        props.activeId,
        (id) => emit('select', id),
        props.all,
        props.unread,
      )
    : [],
)
</script>
