<template>
  <div class="shrink-0">
    <PhoneSearchField
      v-model="text"
      :label="__('Search mail')"
      @commit="remember"
      @clear="runSearch({ ...query, text: undefined })"
    />

    <div class="overflow-x-auto px-4 pb-2 pt-1 [scrollbar-width:none]">
      <div class="flex w-max items-center gap-1.5">
        <SearchAccountMenu size="md" />
        <AdaptiveDropdown :options="folderOptions" :title="__('Folder')">
          <Button v-bind="searchChip(!!query.inMailbox)" :label="folderLabel">
            <template #suffix
              ><span class="lucide-chevron-down size-4" aria-hidden="true"
            /></template>
          </Button>
        </AdaptiveDropdown>
        <Button
          v-for="person in people"
          :key="person.key"
          v-bind="searchChip(!!query[person.key])"
          class="max-w-56"
          :label="person.label"
          @click="pickPerson(person.key)"
        >
          <template #suffix
            ><span class="lucide-chevron-down size-4 shrink-0" aria-hidden="true"
          /></template>
        </Button>
        <AdaptiveDropdown :options="dateOptions" :title="__('Date')">
          <Button v-bind="searchChip(!!(query.after || query.before))" :label="dateLabel">
            <template #suffix
              ><span class="lucide-chevron-down size-4" aria-hidden="true"
            /></template>
          </Button>
        </AdaptiveDropdown>
        <Button
          v-bind="searchChip(query.isRead === 'false')"
          :label="__('Unread')"
          @click="toggle('isRead', 'false')"
        />
        <Button
          v-bind="searchChip(query.hasAttachment === 'true')"
          :label="__('Has attachments')"
          @click="toggle('hasAttachment', 'true')"
        />
        <Button
          v-for="extra in extraFilters"
          :key="extra.key"
          v-bind="searchChip(true)"
          :label="extra.label"
          :aria-label="__('Remove {0}', [extra.label])"
          @click="setFilter(extra.key, undefined)"
        >
          <template #suffix><span class="lucide-x size-3.5" aria-hidden="true" /></template>
        </Button>
      </div>
    </div>
    <p v-if="count !== undefined" class="text-ink-gray-5 flex h-6 items-center px-4 text-sm">
      <span v-if="count === null" class="bg-surface-gray-3 h-3 w-20 animate-pulse rounded-4" />
      <template v-else>{{ count }}</template>
    </p>

    <SearchDateRangeSheet
      v-model:open="pickingRange"
      :after="query.after"
      :before="query.before"
      @pick="setDates"
    />
    <SearchPersonSheet
      v-model:open="pickingPerson"
      :title="personField === 'from' ? __('From') : __('To')"
      :typed-label="
        (typed) =>
          personField === 'from' ? __('Mail from “{0}”', [typed]) : __('Mail to “{0}”', [typed])
      "
      :account="searchedAccount"
      :value="query[personField]"
      @pick="(person) => setFilter(personField, person)"
    />
  </div>
</template>

<script setup lang="ts">
import { watchDebounced } from '@vueuse/core'
import { Button } from 'frappe-ui'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import SearchDateRangeSheet from '@/apps/mail/components/mobile/SearchDateRangeSheet.vue'
import SearchPersonSheet from '@/apps/mail/components/mobile/SearchPersonSheet.vue'
import SearchAccountMenu from '@/apps/mail/components/SearchAccountMenu.vue'
import { useRecentMailSearches } from '@/apps/mail/composables/recentMailSearches'
import { useSearchAccount } from '@/apps/mail/composables/useSearchAccount'
import { isSearchFilterKey, mailSearchRoute } from '@/apps/mail/utils/composables'
import { dateRangeLabel, searchDatePresets, searchLabel } from '@/apps/mail/utils/phoneSearch'
import { folderIcon } from '@/apps/mail/utils/useThreadActions'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import { searchChip } from '@/platform/phone-search'
import PhoneSearchField from '@/platform/phone-search/PhoneSearchField.vue'
import { translate as __ } from '@/platform/translation'

defineProps<{ count?: string | null }>()

const route = useRoute()
const router = useRouter()
const { rememberSearch } = useRecentMailSearches()
const { searchesAll, searchedAccount, folders } = useSearchAccount()

const query = computed<Record<string, string>>(() =>
  Object.fromEntries(
    Object.entries(route.query).flatMap(([key, value]) => {
      const scalar = Array.isArray(value) ? value[0] : value
      return typeof scalar === 'string' && scalar ? [[key, scalar]] : []
    }),
  ),
)
const runSearch = (next: Record<string, string | undefined>) => {
  const kept = Object.fromEntries(
    Object.entries(next).filter((entry): entry is [string, string] => !!entry[1]),
  )
  return router.replace(mailSearchRoute(searchedAccount.value, kept))
}
const setFilter = (key: string, value: string | undefined) =>
  runSearch({ ...query.value, [key]: value })
const toggle = (key: string, value: string) =>
  setFilter(key, query.value[key] === value ? undefined : value)

const text = ref(query.value.text ?? '')
watchDebounced(
  text,
  (typed) => {
    if (typed.trim() !== (query.value.text ?? ''))
      void runSearch({ ...query.value, text: typed.trim() })
  },
  { debounce: 300 },
)
watch(
  () => query.value.text ?? '',
  (asked) => {
    if (asked !== text.value.trim()) text.value = asked
  },
)
const remember = () =>
  rememberSearch({
    text: query.value.text ?? '',
    filters: Object.fromEntries(
      Object.entries(query.value).filter(([key]) => isSearchFilterKey(key)),
    ),
    label: searchLabel(query.value, folderName),
    account: searchesAll.value ? undefined : searchedAccount.value,
  })
defineExpose({ remember })

const folderName = (id: string) => folders.value.find((mailbox) => mailbox.id === id)?._name ?? id
const folderLabel = computed(() =>
  query.value.inMailbox ? folderName(query.value.inMailbox) : __('Folder'),
)
const folderOptions = computed(() => [
  {
    label: __('Any folder'),
    icon: 'lucide-folders',
    selected: !query.value.inMailbox,
    onClick: () => setFilter('inMailbox', undefined),
  },
  ...folders.value.map((mailbox) => ({
    label: mailbox._name,
    icon: folderIcon(mailbox),
    selected: query.value.inMailbox === mailbox.id,
    onClick: () => setFilter('inMailbox', mailbox.id),
  })),
])

const presets = computed(() => searchDatePresets())
const preset = computed(() =>
  query.value.after ? undefined : presets.value.find((p) => p.before === query.value.before),
)
const hasDates = computed(() => !!(query.value.after || query.value.before))
const dateLabel = computed(() =>
  !hasDates.value ? __('Date') : (preset.value?.label ?? dateRangeLabel(query.value)),
)
const setDates = (dates: { after?: string; before?: string }) =>
  runSearch({ ...query.value, after: dates.after, before: dates.before })
const pickingRange = ref(false)
const dateOptions = computed(() => [
  { label: __('Any time'), selected: !hasDates.value, onClick: () => setDates({}) },
  ...presets.value.map((option) => ({
    label: option.label,
    selected: preset.value === option,
    onClick: () => setDates({ before: option.before }),
  })),
  {
    label: __('Custom range'),
    selected: hasDates.value && !preset.value,
    onClick: () => (pickingRange.value = true),
  },
])

const personField = ref<'from' | 'to'>('from')
const pickingPerson = ref(false)
const pickPerson = (field: 'from' | 'to') => {
  personField.value = field
  pickingPerson.value = true
}
const people = computed(() => [
  {
    key: 'from' as const,
    label: query.value.from ? __('From {0}', [query.value.from]) : __('From'),
  },
  { key: 'to' as const, label: query.value.to ? __('To {0}', [query.value.to]) : __('To') },
])

const EXTRA_LABELS = [
  ['cc', __('cc')],
  ['bcc', __('bcc')],
  ['with', __('with')],
  ['subject', __('subject')],
] as const
const extraFilters = computed(() =>
  EXTRA_LABELS.flatMap(([key, word]) =>
    query.value[key] ? [{ key, label: `${word}: ${query.value[key]}` }] : [],
  ),
)
</script>
