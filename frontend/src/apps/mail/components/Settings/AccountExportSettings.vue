<template>
  <div class="flex flex-col gap-5">
    <FormControl
      v-if="accountOptions.length > 1 && !isUnavailable"
      v-model="accountId"
      :label="__('Export from')"
      type="select"
      variant="outline"
      :options="accountOptions"
    />
    <LoadFailed
      v-if="exports.error && !exports.data"
      variant="section"
      :title="__('Could not load your exports')"
      :retry="() => exports.refetch()"
    />
    <div
      v-else-if="!listing"
      class="flex justify-center py-6"
      role="status"
      :aria-label="__('Loading')"
    >
      <LoadingIndicator class="size-5 text-ink-gray-5" />
    </div>
    <Alert
      v-if="listing && isUnavailable"
      :title="__('Exporting isn’t available on this server.')"
    />
    <div v-else-if="running" class="flex flex-col gap-2">
      <Progress :value="running.progress" size="md" :label="running.step" role="status" />
      <p v-if="running.detail" class="text-p-sm text-ink-gray-6">{{ running.detail }}</p>
    </div>
    <Alert v-else-if="failureAlert" :title="failureAlert" theme="red" />
    <template v-if="listing && !isUnavailable && !running">
      <p class="text-p-sm text-ink-gray-6">
        {{ __('Suite packs a copy of {0} into a .zip file to download.', [nameOf(accountId)]) }}
      </p>
      <fieldset class="flex flex-col gap-2">
        <legend class="mb-2 text-sm leading-tighter text-ink-gray-6">
          {{ __('What to include') }}
        </legend>
        <Checkbox
          v-for="option in CONTENT_OPTIONS"
          :key="option.value"
          :model-value="contents.includes(option.value)"
          :label="option.label"
          @update:model-value="(checked) => include(option.value, Boolean(checked))"
        />
      </fieldset>
      <FormControl
        v-if="contents.includes('Mail')"
        v-model="mailFormat"
        :label="__('Mail format')"
        :description="__('mbox puts each folder in one file.')"
        type="select"
        variant="outline"
        :options="MAIL_FORMAT_OPTIONS"
      />
    </template>
    <ul
      v-if="rows.length && !isUnavailable"
      class="flex flex-col divide-y divide-outline-gray-1 border-y border-outline-gray-1"
      :aria-label="__('Exports of this account')"
    >
      <li v-for="row in rows" :key="row.name" class="flex items-start justify-between gap-3 py-2.5">
        <div class="flex min-w-0 flex-col gap-1">
          <div class="flex items-center gap-2">
            <span class="text-base text-ink-gray-8">
              {{ formatSystemDateTime(row.creation, 'MMM D, YYYY h:mm A') }}
            </span>
            <Badge :theme="getTheme(row.status)" :label="statusLabel(row.status)" />
          </div>
          <p class="text-p-sm text-ink-gray-6">{{ describeContents(row) }}</p>
          <p class="text-p-sm text-ink-gray-6">{{ describeResult(row) }}</p>
          <p v-if="describeDownload(row)" class="text-p-sm text-ink-gray-6">
            {{ describeDownload(row) }}
          </p>
        </div>
        <a
          v-if="row.is_downloadable"
          class="shrink-0 text-base text-ink-blue-link hover:underline"
          :href="getDownloadUrl(row.name)"
          download
        >
          {{ __('Download') }}
        </a>
      </li>
    </ul>
    <ErrorMessage :message="refusal" />
    <SettingsDialogActions v-if="listing && !isUnavailable">
      <Button :label="__('View history')" href="/mail/imports-exports?tab=export" />
      <Button
        v-if="running"
        :label="__('Cancel export')"
        :loading="cancelExport.isPending"
        @click="cancel()"
      />
      <Button
        v-else
        :label="__('Start export')"
        variant="solid"
        :loading="startExport.isPending"
        :disabled="!canStart"
        @click="start()"
      />
    </SettingsDialogActions>
  </div>
</template>

<script setup lang="ts">
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  ErrorMessage,
  FormControl,
  LoadingIndicator,
  Progress,
} from 'frappe-ui'
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'

import { api, useMutation, useQuery, type InputOf, type OutputOf } from '@/api'
import { statusLabel } from '@/apps/mail/components/ImportsExports/statuses'
import { useMailSocket } from '@/apps/mail/socket'
import { userStore } from '@/apps/mail/stores/user'
import { getTheme } from '@/apps/mail/utils'
import {
  CONTENT_OPTIONS,
  describeContents,
  describeDownload,
  describeFailure,
  describeProgress,
  describeResult,
  getDownloadUrl,
  isUnderWay,
  MAIL_FORMAT_OPTIONS,
  type Content,
  type MailFormat,
} from '@/apps/mail/utils/accountExports'
import { formatSystemDateTime } from '@/apps/mail/utils/datetime'
import { accountName } from '@/apps/mail/utils/providerImports'
import { confirm, failureText } from '@/platform/feedback'
import { LoadFailed } from '@/platform/load-failed'
import SettingsDialogActions from '@/platform/settings/SettingsDialogActions.vue'
import { translate as __ } from '@/platform/translation'

const store = userStore()
const socket = useMailSocket()
const accountId = ref(store.accountId || store.userResource.data?.accounts[0]?.id || '')
const contents = ref<Content[]>(CONTENT_OPTIONS.map((option) => option.value))
const mailFormat = ref<MailFormat>('Maildir')

const exports = useQuery(api.mail.accountExports.list, () =>
  accountId.value ? { account: accountId.value } : false,
)
const startExport = useMutation(api.mail.accountExports.start, { silent: true })
const cancelExport = useMutation(api.mail.accountExports.cancel, { silent: true })

const lastListing = shallowRef<OutputOf<typeof api.mail.accountExports.list>>()
watch(
  () => exports.data,
  (data) => {
    if (data) lastListing.value = data
  },
  { immediate: true },
)
const listing = computed(() => exports.data ?? lastListing.value)

const refresh = () => void exports.refetch().catch(() => {})
socket.on('account_export_updated', refresh)
onScopeDispose(() => socket.off('account_export_updated', refresh))

const accounts = computed(() => store.userResource.data?.accounts ?? [])
const nameOf = (id: string) => accountName(accounts.value, id)
const accountOptions = computed(() =>
  accounts.value.map((account) => ({ label: nameOf(account.id), value: account.id })),
)

const rows = computed(() => exports.data?.rows ?? [])
const latest = computed(() => rows.value[0])
const isUnavailable = computed(() => listing.value?.is_available === false)
const running = computed(() => {
  const row = latest.value
  if (!row || !isUnderWay(row)) return undefined
  return { ...describeProgress(row, nameOf(row.account)), progress: row.progress }
})
const failureAlert = computed(() => (latest.value ? describeFailure(latest.value) : ''))
const refusal = computed(() => {
  const error = startExport.error ?? cancelExport.error
  return error ? failureText(error) : undefined
})
const canStart = computed(() => Boolean(exports.data) && contents.value.length > 0)

watch(running, (underWay) => {
  if (!underWay) cancelExport.reset()
})
watch(accountId, () => {
  startExport.reset()
  cancelExport.reset()
  refresh()
})

function include(content: Content, checked: boolean) {
  const chosen = new Set(contents.value)
  if (checked) chosen.add(content)
  else chosen.delete(content)
  contents.value = CONTENT_OPTIONS.map((option) => option.value).filter((value) =>
    chosen.has(value),
  )
}

async function start() {
  const input: InputOf<typeof api.mail.accountExports.start> = {
    account: accountId.value,
    contents: contents.value,
  }
  if (contents.value.includes('Mail')) input.mail_format = mailFormat.value
  await startExport.run(input)
}

async function cancel() {
  if (!latest.value) return
  const agreed = await confirm({
    title: __('Cancel this export?'),
    message: __('What was read so far is thrown away. To get a copy, you start a new export.'),
    confirmLabel: __('Cancel export'),
    cancelLabel: __('Keep exporting'),
    destructive: true,
  })
  if (!agreed) return
  await cancelExport.run({ name: latest.value.name })
}
</script>
