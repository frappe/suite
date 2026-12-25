<template>
  <div class="flex flex-col gap-5">
    <FormControl
      v-if="accountOptions.length > 1 && !isUnavailable"
      v-model="accountId"
      :label="__('Import into')"
      type="select"
      variant="outline"
      :options="accountOptions"
    />
    <LoadFailed
      v-if="imports.error && !imports.data"
      variant="section"
      :title="__('Could not load your imports')"
      :retry="() => imports.refetch()"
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
      :title="__('Importing from another account isn’t available on this server.')"
    />
    <div v-else-if="running" class="flex flex-col gap-2">
      <Progress :value="running.progress" size="md" :label="running.step" role="status" />
      <p class="text-p-sm text-ink-gray-6">{{ running.detail }}</p>
    </div>
    <Alert v-else-if="failureAlert" :title="failureAlert" theme="red" />
    <template v-if="listing && !isUnavailable">
      <div v-show="!running && !isResuming" class="contents">
        <p v-if="accountOptions.length === 1" class="text-p-sm text-ink-gray-6">
          {{ __('Everything is copied into {0}.', [nameOf(accountId)]) }}
        </p>
        <FormControl
          v-model="source.source"
          :label="__('What to import')"
          type="select"
          variant="outline"
          :options="sourceOptions"
          required
        />
        <FormControl
          v-if="providerOptions.length"
          v-model="source.provider"
          :label="__('Import from')"
          :description="googleHint"
          type="select"
          variant="outline"
          :options="providerOptions"
          required
        />
        <template v-if="needsHost">
          <FormControl
            v-model="source.host"
            :label="source.source === 'IMAP' ? __('IMAP server') : __('Filter server')"
            :description="__('Such as mail.example.com.')"
            variant="outline"
            required
          />
          <FormControl v-model="source.port" :label="__('Port')" type="number" variant="outline" />
        </template>
        <FormControl
          v-if="needsUrl"
          v-model="source.url"
          :label="__('Server address')"
          :description="__('Starts with https://, such as https://dav.example.com.')"
          variant="outline"
          required
        />
        <SettingsFileField
          v-if="isFile"
          :key="`${source.source}:${starts}`"
          :label="__('File')"
          :description="fileHelp"
          accept=".zip,.tgz,.tar.gz"
          :upload="uploadFile"
          :progress="uploaded"
        />
        <FormControl
          v-else
          v-model="source.email_address"
          :label="
            source.provider === 'Other' ? __('Email address or user name') : __('Email address')
          "
          variant="outline"
          autocomplete="off"
          required
        />
      </div>
      <FormControl
        v-if="takesPassword && !running"
        v-model="source.password"
        :label="__('App password')"
        type="password"
        variant="outline"
        autocomplete="off"
        :required="!isResuming"
      >
        <template #description>
          {{ passwordHelp }}
          <a
            v-if="passwordGuide"
            class="text-ink-blue-link hover:underline"
            :href="passwordGuide"
            target="_blank"
            rel="noopener noreferrer"
          >
            {{ __('How to create one') }}
          </a>
        </template>
      </FormControl>
    </template>
    <ErrorMessage :message="refusal" />
    <SettingsDialogActions v-if="listing && !isUnavailable">
      <Button :label="__('View history')" href="/mail/imports-exports?tab=import" />
      <Button
        v-if="isRunning"
        :label="__('Cancel import')"
        :loading="cancelImport.isPending"
        @click="cancel()"
      />
      <template v-else-if="isResuming">
        <Button :label="__('Start a new import')" @click="startOver()" />
        <Button
          :label="__('Resume import')"
          variant="solid"
          :loading="resumeImport.isPending"
          :disabled="needsPassword && !source.password"
          @click="resume()"
        />
      </template>
      <Button
        v-else
        :label="__('Start import')"
        variant="solid"
        :loading="startImport.isPending"
        :disabled="!canStart"
        @click="start()"
      />
    </SettingsDialogActions>
  </div>
</template>

<script setup lang="ts">
import { Alert, Button, ErrorMessage, FormControl, LoadingIndicator, Progress } from 'frappe-ui'
import { computed, onScopeDispose, reactive, ref, shallowRef, watch, type Component } from 'vue'

import { api, useMutation, useQuery, type InputOf, type OutputOf } from '@/api'
import { uploadArchive } from '@/apps/mail/client/providerImportUpload'
import GmailLogo from '@/apps/mail/components/Icons/GmailLogo.vue'
import ICloudLogo from '@/apps/mail/components/Icons/ICloudLogo.vue'
import YahooLogo from '@/apps/mail/components/Icons/YahooLogo.vue'
import { useMailSocket } from '@/apps/mail/socket'
import { userStore } from '@/apps/mail/stores/user'
import {
  accountName,
  describeFailure,
  describeProgress,
  SOURCE_OPTIONS,
} from '@/apps/mail/utils/providerImports'
import { confirm, failureText } from '@/platform/feedback'
import { LoadFailed } from '@/platform/load-failed'
import SettingsDialogActions from '@/platform/settings/SettingsDialogActions.vue'
import SettingsFileField from '@/platform/settings/SettingsFileField.vue'
import { translate as __ } from '@/platform/translation'

type Source = Required<Omit<InputOf<typeof api.mail.providerImports.start>, 'account'>>
type Kind = Source['source']

const store = userStore()
const socket = useMailSocket()
const accountId = ref(store.accountId || store.userResource.data?.accounts[0]?.id || '')
const uploaded = ref(0)
const uploading = ref(false)
const isStartingOver = ref(false)
const starts = ref(0)
const source = reactive<Source>({
  source: 'IMAP',
  provider: 'Other',
  email_address: '',
  password: '',
  host: '',
  port: null,
  url: '',
  upload_id: '',
})

const imports = useQuery(api.mail.providerImports.list, () =>
  accountId.value ? { account: accountId.value } : false,
)
const startImport = useMutation(api.mail.providerImports.start, { silent: true })
const resumeImport = useMutation(api.mail.providerImports.resume, { silent: true })
const cancelImport = useMutation(api.mail.providerImports.cancel, { silent: true })

const lastListing = shallowRef<OutputOf<typeof api.mail.providerImports.list>>()
watch(
  () => imports.data,
  (data) => {
    if (data) lastListing.value = data
  },
  { immediate: true },
)
const listing = computed(() => imports.data ?? lastListing.value)

const refresh = () => void imports.refetch().catch(() => {})
socket.on('provider_import_updated', refresh)
onScopeDispose(() => socket.off('provider_import_updated', refresh))

const accounts = computed(() => store.userResource.data?.accounts ?? [])
const nameOf = (id: string) => accountName(accounts.value, id)
const accountOptions = computed(() =>
  accounts.value.map((account) => ({ label: nameOf(account.id), value: account.id })),
)
const presets = computed(() => listing.value?.sources ?? [])
const preset = computed(() => presets.value.find((option) => option.source === source.source))
const isUpload = (kind: Kind) =>
  presets.value.some((option) => option.source === kind && option.is_upload)
const sourceOptions = computed(() =>
  SOURCE_OPTIONS.filter((option) => presets.value.some((known) => known.source === option.value)),
)
watch(
  () => preset.value?.source,
  (kind) => {
    if (!kind) return
    source.provider = preset.value?.providers[0] ?? 'Other'
    source.port = preset.value?.default_port ?? null
    source.upload_id = ''
  },
  { immediate: true },
)

const latest = computed(() => imports.data?.rows[0])
const isUnavailable = computed(() => listing.value?.is_available === false)
const isRunning = computed(() => ['Queued', 'In Progress'].includes(latest.value?.status ?? ''))
const isResuming = computed(() => latest.value?.can_resume === true && !isStartingOver.value)
const wasRefused = computed(() => latest.value?.failure === 'Provider Refused')
const needsPassword = computed(
  () => takesPassword.value && (wasRefused.value || latest.value?.retries_left === 0),
)
const refusal = computed(() => {
  const error = startImport.error ?? resumeImport.error ?? cancelImport.error
  return error ? failureText(error) : undefined
})
watch(isRunning, (running) => {
  if (!running) cancelImport.reset()
})
watch([() => latest.value?.name, () => latest.value?.status], () => (isStartingOver.value = false))
watch([isResuming, accountId, () => latest.value?.name], () => (source.password = ''))
watch(accountId, () => {
  for (const mutation of [startImport, resumeImport, cancelImport]) mutation.reset()
  refresh()
})

const isFile = computed(() => preset.value?.is_upload === true)
const takesPassword = computed(
  () => !isUpload(isResuming.value && latest.value ? latest.value.source : source.source),
)
const LOGOS: Partial<Record<Source['provider'], Component>> = {
  Gmail: GmailLogo,
  iCloud: ICloudLogo,
  Yahoo: YahooLogo,
}
const providerOptions = computed(() => {
  const named = (preset.value?.providers ?? []).map((provider) => ({
    label: provider,
    value: provider,
    icon: LOGOS[provider],
  }))
  const other =
    source.source === 'IMAP' ? __('Another mail server') : __('Another calendar or contacts server')
  return named.length ? [...named, { label: other, value: 'Other', icon: 'lucide-server' }] : []
})
const isOwnServer = computed(() => !isFile.value && source.provider === 'Other')
const needsHost = computed(() => isOwnServer.value && preset.value?.default_port != null)
const needsUrl = computed(() => isOwnServer.value && preset.value?.default_port == null)
const googleHint = computed(() =>
  source.source === 'CalDAV' || source.source === 'CardDAV'
    ? __('To bring calendars and contacts from Google, import a Google Takeout archive.')
    : undefined,
)
const canStart = computed(() => {
  if (!imports.data) return false
  if (isFile.value) return Boolean(source.upload_id) && !uploading.value
  if (needsHost.value && !source.host) return false
  if (needsUrl.value && !source.url) return false
  return Boolean(source.email_address && source.password)
})
const fileHelp = computed(() =>
  source.source === 'Maildir'
    ? __('A .zip, .tgz or .tar.gz file of a Maildir folder.')
    : __('The .zip or .tgz file from Google Takeout, with your mail, calendars and contacts.'),
)

async function uploadFile(file: File, signal: AbortSignal) {
  uploading.value = true
  uploaded.value = 0
  source.upload_id = ''
  try {
    source.upload_id = await uploadArchive(file, signal, (percent) => (uploaded.value = percent))
  } finally {
    uploading.value = false
  }
}

const running = computed(() => {
  const row = latest.value
  if (!row || !isRunning.value) return undefined
  return { ...describeProgress(row, nameOf(row.account)), progress: row.progress }
})
const failureAlert = computed(() =>
  latest.value && !isStartingOver.value ? describeFailure(latest.value) : '',
)

const PASSWORD_GUIDES: Partial<Record<Source['provider'], string>> = {
  Gmail: 'https://support.google.com/accounts/answer/185833',
  iCloud: 'https://support.apple.com/en-us/102654',
  Yahoo: 'https://help.yahoo.com/kb/SLN15241.html',
}
const passwordHelp = computed(() => {
  if (isResuming.value && needsPassword.value) return __('Enter it again, or a new one.')
  if (isResuming.value) return __('Only needed if it has changed.')
  if (source.provider === 'Gmail')
    return __(
      'Not your Google password. Turn on 2-Step Verification, then create an app password in your Google Account under Security.',
    )
  if (source.provider === 'iCloud')
    return __(
      'Not your Apple Account password. Sign in at account.apple.com, open Sign-In and Security, then App-Specific Passwords.',
    )
  if (source.provider === 'Yahoo')
    return __(
      'Not your Yahoo password. Open Account Security in your Yahoo account, then Generate app password.',
    )
  return __('A password made for other apps, not the one you sign in with.')
})
const passwordGuide = computed(() =>
  isResuming.value || isFile.value ? undefined : PASSWORD_GUIDES[source.provider],
)

async function start() {
  await startImport.run(
    isFile.value
      ? { account: accountId.value, source: source.source, upload_id: source.upload_id }
      : {
          account: accountId.value,
          source: source.source,
          provider: source.provider,
          email_address: source.email_address,
          password: source.password,
          host: needsHost.value ? source.host : null,
          port: needsHost.value ? Number(source.port) : null,
          url: needsUrl.value ? source.url : null,
        },
  )
  source.password = ''
  source.upload_id = ''
  starts.value += 1
}

async function resume() {
  if (!latest.value) return
  await resumeImport.run({ name: latest.value.name, password: source.password || null })
  source.password = ''
}

function startOver() {
  isStartingOver.value = true
  resumeImport.reset()
}

async function cancel() {
  if (!latest.value) return
  const agreed = await confirm({
    title: __('Cancel this import?'),
    message: __(
      'What was already copied stays in this account. To bring the rest, you start a new import.',
    ),
    confirmLabel: __('Cancel import'),
    cancelLabel: __('Keep importing'),
    destructive: true,
  })
  if (!agreed) return
  await cancelImport.run({ name: latest.value.name })
}
</script>
