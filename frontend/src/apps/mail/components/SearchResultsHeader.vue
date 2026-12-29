<template>
  <div class="flex flex-col gap-2.5 border-b px-3.5 py-3 sm:px-5">
    <FormControl
      type="text"
      size="sm"
      class="w-full cursor-pointer [&_input]:cursor-pointer"
      :class="{ 'max-w-2xl': !showReadingPane }"
      :model-value="searchQuery"
      :placeholder="__('Search')"
      :aria-label="__('Edit search')"
      readonly
      variant="outline"
      @mousedown.prevent="openSearch"
    >
      <template #prefix>
        <span class="lucide-search text-ink-gray-5 size-4" aria-hidden="true" />
      </template>
    </FormControl>
    <div
      v-if="searchFilterChips.length || hasMultipleAccounts"
      class="flex items-start gap-2"
      :class="{ 'max-w-2xl': !showReadingPane }"
    >
      <div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        <SearchAccountMenu />
        <span
          v-for="chip in searchFilterChips"
          :key="chip.key"
          class="bg-surface-gray-2 hover:bg-surface-gray-3 text-ink-gray-8 inline-flex h-7 cursor-pointer items-center gap-1 rounded-4 pl-2 pr-1 text-sm"
          @click="openSearch"
        >
          <span class="max-w-40 truncate">{{ chip.label }}</span>
          <button
            class="text-ink-gray-5 hover:text-ink-gray-8 rounded-4 p-1"
            :aria-label="__('Remove filter')"
            @click.stop="removeSearchFilter(chip.key)"
          >
            <span class="lucide-x size-3" aria-hidden="true" />
          </button>
        </span>
      </div>
      <Button
        v-if="searchFilterChips.length"
        variant="ghost"
        class="-mr-2 shrink-0 text-sm"
        :label="__('Clear')"
        @click="clearSearch"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { Button, FormControl } from 'frappe-ui'
import { computed, inject } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import SearchAccountMenu from '@/apps/mail/components/SearchAccountMenu.vue'
import { useSearchAccount } from '@/apps/mail/composables/useSearchAccount'
import { getAttachmentOptions, getReadStatusOptions } from '@/apps/mail/constants'
import { userStore } from '@/apps/mail/stores/user'
import type { UserResource } from '@/apps/mail/types'
import { hasMailSearchQuery, mailSearchRoute } from '@/apps/mail/utils/composables'
import { inboxRoute } from '@/apps/mail/utils/unifiedFolders'
import { useRootStore } from '@/stores/root'

const route = useRoute()
const router = useRouter()
const user = inject<UserResource>('$user')
if (!user) throw new Error('Missing required user provider')
const store = userStore()
const root = useRootStore()

const { hasMultipleAccounts, searchesAll, searchedAccount, folders } = useSearchAccount()

const showReadingPane = computed(() => !!user.data?.show_reading_pane)

const openSearch = () => (root.paletteOpen = true)

const SEARCH_FILTER_LABELS = {
  inMailbox: __('in'),
  subject: __('subject'),
  from: __('from'),
  to: __('to'),
  cc: __('cc'),
  bcc: __('bcc'),
  with: __('with'),
  after: __('after'),
  before: __('before'),
} satisfies Record<string, string>
const optionLabel = (options: { label: string; value: string }[], value: string) =>
  options.find((o) => o.value === value)?.label ?? value

const searchQuery = computed(
  () => ((Array.isArray(route.query.text) ? route.query.text[0] : route.query.text) ?? '') || '',
)

const searchFilterChips = computed(() => {
  const query = route.query
  const chips: { key: string; label: string }[] = []
  for (const key of Object.keys(SEARCH_FILTER_LABELS)) {
    const value = query[key]
    if (!value) continue
    const display =
      key === 'inMailbox'
        ? (folders.value.find((m) => m.id === value)?._name ?? String(value))
        : String(value)
    chips.push({
      key,
      label: `${Object.entries(SEARCH_FILTER_LABELS).find(([name]) => name === key)?.[1] ?? key}: ${display}`,
    })
  }
  if (query.hasAttachment)
    chips.push({
      key: 'hasAttachment',
      label: optionLabel(getAttachmentOptions(), String(query.hasAttachment)),
    })
  if (query.isRead)
    chips.push({ key: 'isRead', label: optionLabel(getReadStatusOptions(), String(query.isRead)) })
  return chips
})

const searchWith = (query: Record<string, string>) => {
  if (!hasMailSearchQuery(query)) return exitSearch()
  router.push(mailSearchRoute(searchedAccount.value, query))
}
const removeSearchFilter = (key: string) => {
  const query: Record<string, string> = {}
  for (const [name, value] of Object.entries(route.query)) {
    const scalar = Array.isArray(value) ? value[0] : value
    if (typeof scalar === 'string') query[name] = scalar
  }
  delete query[key]
  searchWith(query)
}
const clearSearch = () =>
  searchWith({
    ...(searchQuery.value && { text: searchQuery.value }),
    ...(searchesAll.value && { all_accounts: '1' }),
  })

const exitSearch = () =>
  router.push(inboxRoute(store.accountId, store.userResource.data?.accounts?.length))
</script>
