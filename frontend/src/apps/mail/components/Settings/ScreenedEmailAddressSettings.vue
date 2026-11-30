<template>
  <SettingsDialogRow
    :title="__('Screened senders')"
    section="mail.inbox.screened-senders"
    :description="__('The senders and domains you accept or block.')"
    :action="__('Manage')"
    size="3xl"
  >
    <div class="flex flex-col gap-5">
      <SettingsDialogActions bar>
        <Button
          icon-left="lucide-plus"
          :label="__('New')"
          :aria-label="__('New sender')"
          :variant="onPhonePage ? 'ghost' : 'subtle'"
          :size="onPhonePage ? 'md' : 'sm'"
          @click="addSender"
        />
      </SettingsDialogActions>
      <template v-if="screenedAddresses.data?.length && onPhonePage">
        <div class="flex shrink-0 gap-2">
          <FormControl
            v-model="search"
            type="text"
            variant="outline"
            size="md"
            :placeholder="__('Search')"
            class="flex-1"
          >
            <template #prefix>
              <FeatherIcon name="search" class="text-ink-gray-5 w-4" />
            </template>
          </FormControl>
          <AdaptiveDropdown :options="phoneSortOptions" :title="__('Sort by')">
            <Button
              variant="outline"
              size="md"
              icon="lucide-arrow-down-up"
              :aria-label="__('Sort by')"
            />
          </AdaptiveDropdown>
        </div>
        <div v-if="rows.length" class="divide-outline-gray-1 -mt-2 flex flex-col divide-y">
          <button
            v-for="row in rows"
            :key="row.email"
            type="button"
            class="flex min-w-0 items-center gap-3 py-3 text-left text-base"
            @click="pick(row.email)"
          >
            <span class="text-ink-gray-8 min-w-0 flex-1 truncate">{{ row.email }}</span>
            <span class="text-ink-gray-5 shrink-0">{{ row.action }}</span>
          </button>
        </div>
        <p v-else class="text-ink-gray-6 text-base">
          {{ __('No screened senders match your search.') }}
        </p>
        <AdaptiveDropdown v-model:open="pickedOpen" :options="pickedOptions" :title="picked" />
      </template>
      <template v-else-if="screenedAddresses.data?.length">
        <div class="flex shrink-0 gap-2">
          <FormControl
            v-model="search"
            type="text"
            variant="outline"
            :placeholder="__('Search screened senders')"
            class="flex-1"
          >
            <template #prefix>
              <FeatherIcon name="search" class="text-ink-gray-5 w-4" />
            </template>
          </FormControl>
          <div class="flex">
            <AdaptiveDropdown :options="sortOptions" :title="__('Sort by')">
              <Button
                variant="outline"
                :label="sortLabel"
                icon-right="lucide-chevron-down"
                class="!rounded-r-none"
              />
            </AdaptiveDropdown>
            <Button
              variant="outline"
              :icon="sortDir === 'asc' ? 'lucide-arrow-up' : 'lucide-arrow-down'"
              :tooltip="sortDir === 'asc' ? __('Ascending') : __('Descending')"
              :aria-label="sortDir === 'asc' ? __('Ascending') : __('Descending')"
              class="-ml-px !rounded-l-none"
              @click="toggleSortDir"
            />
          </div>
        </div>

        <div v-if="rows.length" class="flex max-h-80 flex-col">
          <ListView ref="listView" class="!w-full" :columns="COLUMNS" :rows="rows" row-key="email">
            <ListHeader />
            <ListRows />
            <ListSelectBanner class="max-sm:!min-w-0">
              <template #default="{ selections, unselectAll }">
                <span class="text-ink-gray-9 shrink-0">
                  {{ __('{0} selected', [String(selections.size)]) }}
                </span>
                <div class="ml-auto flex items-center gap-1">
                  <AdaptiveDropdown :options="bulkActionOptions" :title="__('Change action')">
                    <Button
                      variant="ghost"
                      :label="__('Change action')"
                      icon-right="lucide-chevron-down"
                    />
                  </AdaptiveDropdown>
                  <Button
                    variant="ghost"
                    theme="red"
                    :label="__('Remove')"
                    @click="removeSelected"
                  />
                  <Button
                    icon="lucide-x"
                    variant="ghost"
                    :aria-label="__('Clear selection')"
                    @click="unselectAll"
                  />
                </div>
              </template>
            </ListSelectBanner>
          </ListView>
        </div>
        <div v-else class="text-ink-gray-6 text-sm">
          <p>{{ __('No screened senders match your search.') }}</p>
        </div>
      </template>
      <SettingsEmptyList v-else :title="__('No screened senders yet')" :description="MESSAGE" />

      <AddScreenedSenderModal v-model="showAddModal" />
      <AdaptiveDialog v-model:open="showRemoveModal" v-bind="removeModalOptions" />
    </div>
  </SettingsDialogRow>
  <SettingsRow
    :title="__('When blocking a sender')"
    :description="__('What to do with their mail already in your Inbox.')"
  >
    <Select
      :model-value="activeAccount?.on_block_old_mail"
      :options="ON_BLOCK_OLD_MAIL_OPTIONS"
      :disabled="setScreening.isPending"
      @update:model-value="setOnBlockOldMail"
    />
  </SettingsRow>
</template>

<script setup lang="ts">
import { Button, FormControl, Select, SettingsRow } from 'frappe-ui'
import {
  Icon as FeatherIcon,
  ListHeader,
  ListRows,
  ListSelectBanner,
  ListView,
} from 'frappe-ui/experimental'
import { computed, inject, ref, useTemplateRef } from 'vue'

import { api, useMutation, type InputOf } from '@/api'
import AddScreenedSenderModal from '@/apps/mail/components/Modals/AddScreenedSenderModal.vue'
import { userStore } from '@/apps/mail/stores/user'
import type { ScreenedAddress, ScreeningAction } from '@/apps/mail/types'
import { getFormattedDate, raiseToast } from '@/apps/mail/utils'
import { formatSystemDateTime } from '@/apps/mail/utils/datetime'
import AdaptiveDialog from '@/platform/feedback/AdaptiveDialog.vue'
import AdaptiveDropdown from '@/platform/feedback/AdaptiveDropdown.vue'
import SettingsDialogActions from '@/platform/settings/SettingsDialogActions.vue'
import SettingsDialogRow from '@/platform/settings/SettingsDialogRow.vue'
import SettingsEmptyList from '@/platform/settings/SettingsEmptyList.vue'
import { translate as __ } from '@/platform/translation'

const store = userStore()
const { screenedAddresses } = store
const search = ref('')
const listViewRef = useTemplateRef('listView')
const showAddModal = ref(false)
function addSender() {
  showAddModal.value = true
}

const showRemoveModal = ref(false)
const removing = ref<string[]>([])

const onPhonePage = inject('app-settings-mobile-page', false)
const picked = ref<string>()
const pickedOpen = ref(false)
function pick(email: string) {
  picked.value = email
  pickedOpen.value = true
}

const activeAccount = computed(() =>
  store.userResource?.data?.accounts?.find((a) => a.id === store.accountId),
)
const setScreening = useMutation(api.mail.settings.updateAccount)

const ON_BLOCK_OLD_MAIL_OPTIONS = [
  { label: __('Ask each time'), value: 'Ask' as const },
  { label: __('Move old mail to Junk'), value: 'Move to Junk' as const },
  { label: __('Keep old mail'), value: 'Keep' as const },
]
async function setOnBlockOldMail(value: unknown) {
  const choice = ON_BLOCK_OLD_MAIL_OPTIONS.find((option) => option.value === value)
  if (!choice) return

  await setScreening.run({
    account: store.accountId,
    changes: { on_block_old_mail: choice.value },
  })
}

const ACTION_LABELS: Partial<Record<ScreeningAction, string>> = {
  Accepted: __('Accept'),
  Spam: __('Block'),
}

type SortField = 'modified' | 'creation' | 'email'
const SORT_LABELS: Record<SortField, string> = {
  modified: __('Last modified'),
  creation: __('Created'),
  email: __('Email'),
}
const sortField = ref<SortField>('modified')
const sortDir = ref<'asc' | 'desc'>('desc')
const sortLabel = computed(() => SORT_LABELS[sortField.value])
const sortOptions = computed(() =>
  (['modified', 'creation', 'email'] satisfies SortField[]).map((field) => ({
    label: SORT_LABELS[field],
    onClick: () => (sortField.value = field),
  })),
)
const toggleSortDir = () => (sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc')
const phoneSortOptions = computed(() => [
  {
    group: __('Sort by'),
    options: (['modified', 'creation', 'email'] satisfies SortField[]).map((field) => ({
      label: SORT_LABELS[field],
      selected: sortField.value === field,
      onClick: () => (sortField.value = field),
    })),
  },
  {
    group: __('Order'),
    options: (['asc', 'desc'] as const).map((dir) => ({
      label: dir === 'asc' ? __('Ascending') : __('Descending'),
      selected: sortDir.value === dir,
      onClick: () => (sortDir.value = dir),
    })),
  },
])

const rows = computed(() => {
  const query = search.value.trim().toLowerCase()
  const dir = sortDir.value === 'asc' ? 1 : -1
  return (screenedAddresses.data ?? [])
    .filter((a: ScreenedAddress) => !query || a.email.toLowerCase().includes(query))
    .slice()
    .sort((a: ScreenedAddress, b: ScreenedAddress) => {
      const field = sortField.value
      return a[field].localeCompare(b[field]) * dir
    })
    .map((a: ScreenedAddress) => ({
      email: a.email,
      action: ACTION_LABELS[a.action] ?? a.action,
      modified: a.modified
        ? getFormattedDate(formatSystemDateTime(a.modified, 'YYYY-MM-DDTHH:mm:ss'))
        : '',
    }))
})
const selectedEmails = () =>
  Array.from(listViewRef.value?.selections ?? []).filter(
    (value): value is string => typeof value === 'string',
  )

const editScreenedAddresses = useMutation(api.mail.screening.set)
async function setAction(emails: string[], action: ScreeningAction) {
  const input: InputOf<typeof api.mail.screening.set> = {
    account: store.accountId,
    emails,
    action,
  }
  await editScreenedAddresses.run(input)
  raiseToast(__('Action updated'))
}
async function editScreenedAddressesSubmit({ action }: { action: ScreeningAction }) {
  await setAction(selectedEmails(), action)
  listViewRef.value?.toggleAllRows()
}
const pickedOptions = computed(() => {
  const email = picked.value
  const current = screenedAddresses.data?.find((address) => address.email === email)?.action
  return [
    ...(['Accepted', 'Spam'] satisfies ScreeningAction[]).flatMap((action) =>
      action === current
        ? []
        : [
            {
              label: ACTION_LABELS[action] ?? action,
              onClick: () => email && setAction([email], action),
            },
          ],
    ),
    {
      label: __('Remove'),
      theme: 'red' as const,
      onClick: () => {
        if (!email) return
        removing.value = [email]
        showRemoveModal.value = true
      },
    },
  ]
})
const bulkActionOptions = (['Accepted', 'Spam'] satisfies ScreeningAction[]).map((action) => ({
  label: ACTION_LABELS[action] ?? action,
  onClick: () =>
    editScreenedAddressesSubmit({
      action,
    }),
}))

const unscreenEmailAddresses = useMutation(api.mail.screening.remove)
function removeSelected() {
  removing.value = selectedEmails()
  showRemoveModal.value = true
}
async function unscreenEmailAddressesSubmit() {
  const input: InputOf<typeof api.mail.screening.remove> = {
    account: store.accountId,
    emails: removing.value,
  }
  await unscreenEmailAddresses.run(input)
  raiseToast(__('Senders removed'))
  showRemoveModal.value = false
  if (listViewRef.value?.selections.size) listViewRef.value.toggleAllRows()
}
const removeModalOptions = computed(() => ({
  title:
    removing.value.length === 1
      ? __('Remove {0}?', [removing.value[0]])
      : __('Remove the selected senders?'),
  message: __('They are taken off your screened list.'),
  actions: [
    {
      label: __('Remove senders'),
      variant: 'solid' as const,
      onClick: () => unscreenEmailAddressesSubmit(),
      loading: unscreenEmailAddresses.isPending,
    },
  ],
}))

const COLUMNS = [
  {
    label: __('Email or domain'),
    key: 'email',
    width: 'minmax(0, 3fr)',
  },
  {
    label: __('Action'),
    key: 'action',
    width: 'minmax(0, 1fr)',
  },
  {
    label: __('Last modified'),
    key: 'modified',
    width: 'minmax(0, 1fr)',
  },
]
const MESSAGE = __(
  'Screen specific senders — or a whole domain (e.g. @example.com) — to either reject their messages or send them straight to Junk.',
)
</script>
