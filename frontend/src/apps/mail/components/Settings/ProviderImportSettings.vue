<template>
  <div class="flex flex-col gap-5">
    <Alert
      v-if="isUnavailable"
      :title="__('Importing from another account isn’t available on this server.')"
    />
    <div v-else-if="latest && isRunning" class="flex flex-col gap-2" role="status">
      <p class="text-base text-ink-gray-8">{{ progressText }}</p>
      <Progress :value="latest.progress" size="md" :aria-label="__('Import progress')" />
      <p class="text-p-sm text-ink-gray-6">{{ countText }} {{ timeLeftText }}</p>
    </div>
    <template v-else>
      <Alert v-if="latest" :title="resultText" :theme="resultTheme" />
      <template v-if="!canResume">
        <FormControl
          v-model="source.source"
          :label="__('What to import')"
          type="select"
          variant="outline"
          :options="SOURCE_OPTIONS"
          required
        />
        <FormControl
          v-if="providerOptions.length"
          v-model="source.provider"
          :label="__('Import from')"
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
          :label="__('File')"
          :description="fileHelp"
          accept=".zip,.tgz,.tar.gz"
          :upload="uploadFile"
          :progress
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
      </template>
      <FormControl
        v-if="takesPassword"
        v-model="source.password"
        :label="__('App password')"
        :description="passwordHelp"
        type="password"
        variant="outline"
        autocomplete="off"
        :required="!canResume"
      />
      <ErrorMessage :message="failure" />
    </template>
    <SettingsDialogActions v-if="!isUnavailable">
      <Button
        v-if="isRunning"
        :label="__('Cancel import')"
        :loading="cancelImport.isPending"
        @click="cancel()"
      />
      <template v-else>
        <Button
          v-if="canResume"
          :label="__('Resume import')"
          variant="solid"
          :loading="resumeImport.isPending"
          :disabled="needsPassword && !source.password"
          @click="resume()"
        />
        <Button
          v-else
          :label="__('Start import')"
          variant="solid"
          :loading="startImport.isPending"
          :disabled="!canStart"
          @click="start()"
        />
      </template>
    </SettingsDialogActions>
  </div>
</template>

<script setup lang="ts">
import { Alert, Button, ErrorMessage, FormControl, Progress } from 'frappe-ui'
import { computed, onScopeDispose, reactive, watch } from 'vue'

import { api, useMutation, useQuery, type InputOf, type OutputOf } from '@/api'
import { useMailSocket } from '@/apps/mail/socket'
import { userStore } from '@/apps/mail/stores/user'
import { confirm } from '@/platform/feedback'
import SettingsDialogActions from '@/platform/settings/SettingsDialogActions.vue'
import SettingsFileField from '@/platform/settings/SettingsFileField.vue'
import { translate as __ } from '@/platform/translation'
import { useChunkedUpload } from '@/utils/useChunkedUpload'

type Source = Required<Omit<InputOf<typeof api.mail.providerImports.start>, 'account'>>
type Kind = Source['source']
type Row = OutputOf<typeof api.mail.providerImports.start>
type Item = Row['results'][number]['type']

const SOURCE_OPTIONS: { label: string; value: Kind }[] = [
  { label: __('Mail'), value: 'IMAP' },
  { label: __('Calendars'), value: 'CalDAV' },
  { label: __('Contacts'), value: 'CardDAV' },
  { label: __('Filters'), value: 'ManageSieve' },
  { label: __('A Maildir archive'), value: 'Maildir' },
  { label: __('A Google Takeout archive'), value: 'Takeout' },
]
const NAMED: Record<Kind, Source['provider'][]> = {
  IMAP: ['Gmail', 'iCloud', 'Yahoo'],
  CalDAV: ['iCloud', 'Yahoo'],
  CardDAV: ['iCloud', 'Yahoo'],
  ManageSieve: [],
  Maildir: [],
  Takeout: [],
}
const DEFAULT_PORTS: Partial<Record<Kind, number>> = { IMAP: 993, ManageSieve: 4190 }
const FILES: Kind[] = ['Maildir', 'Takeout']

const store = userStore()
const socket = useMailSocket()
const { progress, upload, uploading } = useChunkedUpload()
const source = reactive<Source>({
  source: 'IMAP',
  provider: 'Gmail',
  email_address: '',
  password: '',
  host: '',
  port: 993,
  url: '',
  file: '',
})
watch(
  () => source.source,
  (kind) => {
    source.provider = NAMED[kind][0] ?? 'Other'
    source.port = DEFAULT_PORTS[kind] ?? null
  },
)

const imports = useQuery(api.mail.providerImports.list, () =>
  store.accountId ? { account: store.accountId } : false,
)
const startImport = useMutation(api.mail.providerImports.start, { silent: true })
const resumeImport = useMutation(api.mail.providerImports.resume, { silent: true })
const cancelImport = useMutation(api.mail.providerImports.cancel, { silent: true })

const refresh = () => void imports.refetch().catch(() => {})
socket.on('provider_import_updated', refresh)
onScopeDispose(() => socket.off('provider_import_updated', refresh))

const latest = computed(() => imports.data?.rows[0])
const isUnavailable = computed(() => imports.data?.is_available === false)
const isRunning = computed(() => ['Queued', 'In Progress'].includes(latest.value?.status ?? ''))
const canResume = computed(() => latest.value?.can_resume === true)
const wasRefused = computed(() => latest.value?.failure === 'Provider Refused')
const needsPassword = computed(
  () => takesPassword.value && (wasRefused.value || latest.value?.retries_left === 0),
)
const failure = computed(
  () => (startImport.error ?? resumeImport.error ?? cancelImport.error)?.message,
)

const isFile = computed(() => FILES.includes(source.source))
const takesPassword = computed(
  () => !FILES.includes(canResume.value && latest.value ? latest.value.source : source.source),
)
const providerOptions = computed(() => {
  const named = NAMED[source.source].map((provider) => ({ label: provider, value: provider }))
  const other =
    source.source === 'IMAP' ? __('Another mail server') : __('Another calendar or contacts server')
  return named.length ? [...named, { label: other, value: 'Other' }] : []
})
const needsHost = computed(
  () =>
    source.source === 'ManageSieve' || (source.source === 'IMAP' && source.provider === 'Other'),
)
const needsUrl = computed(
  () => ['CalDAV', 'CardDAV'].includes(source.source) && source.provider === 'Other',
)
const canStart = computed(() => {
  if (isFile.value) return Boolean(source.file) && !uploading.value
  if (needsHost.value && !source.host) return false
  if (needsUrl.value && !source.url) return false
  return Boolean(source.email_address && source.password)
})
const fileHelp = computed(() =>
  source.source === 'Maildir'
    ? __('A .zip, .tgz or .tar.gz file of a Maildir folder.')
    : __('The .zip or .tgz file from Google Takeout, with your mail, calendars and contacts.'),
)

async function uploadFile(file: File) {
  const uploaded = await upload(file, {
    private: true,
    upload_endpoint: '/api/method/suite.mail.api.provider_imports.upload_provider_import_file',
  })
  source.file = uploaded.file_url
}

function origin(row: Row) {
  if (row.source === 'Maildir') return __('the Maildir archive')
  if (row.source === 'Takeout') return __('the Google Takeout archive')
  return row.provider === 'Other' ? row.email_address : row.provider
}

const READING: Record<Kind, (row: Row) => string> = {
  IMAP: (row) => __('Step 1 of 2: reading your mail from {0}.', [origin(row)]),
  CalDAV: (row) => __('Step 1 of 2: reading your calendars from {0}.', [origin(row)]),
  CardDAV: (row) => __('Step 1 of 2: reading your contacts from {0}.', [origin(row)]),
  ManageSieve: (row) => __('Step 1 of 2: reading your filters from {0}.', [origin(row)]),
  Maildir: () => __('Step 1 of 2: reading your Maildir archive.'),
  Takeout: () => __('Step 1 of 2: reading your Google Takeout archive.'),
}
const COPYING: Record<Kind, () => string> = {
  IMAP: () => __('Step 2 of 2: copying your mail into this account.'),
  CalDAV: () => __('Step 2 of 2: copying your calendars into this account.'),
  CardDAV: () => __('Step 2 of 2: copying your contacts into this account.'),
  ManageSieve: () => __('Step 2 of 2: copying your filters into this account.'),
  Maildir: () => __('Step 2 of 2: copying your mail into this account.'),
  Takeout: () => __('Step 2 of 2: copying your mail, calendars and contacts into this account.'),
}
const COUNTED: Record<Item, (count: number) => string> = {
  Emails: (count) => (count === 1 ? __('1 message') : __('{0} messages', [count.toLocaleString()])),
  'Calendar events': (count) =>
    count === 1 ? __('1 event') : __('{0} events', [count.toLocaleString()]),
  'Contact cards': (count) =>
    count === 1 ? __('1 contact') : __('{0} contacts', [count.toLocaleString()]),
  'Sieve scripts': (count) =>
    count === 1 ? __('1 filter') : __('{0} filters', [count.toLocaleString()]),
}

function listed(row: Row, count: 'copied' | 'failed') {
  const parts = row.results
    .filter((result) => result[count] > 0)
    .map((result) => COUNTED[result.type](result[count]))
  return new Intl.ListFormat(undefined, { type: 'conjunction' }).format(parts)
}

const progressText = computed(() => {
  const row = latest.value
  if (row?.stage === 'Reading') return READING[row.source](row)
  if (row?.stage === 'Copying') return COPYING[row.source]()
  return __('Your import is waiting to start.')
})
const countText = computed(() => {
  const row = latest.value
  if (!row?.stage) return ''
  if (!row.messages_found)
    return row.source === 'IMAP' && row.stage === 'Reading' ? __('Counting your messages.') : ''
  const found = row.messages_found.toLocaleString()
  if (row.stage === 'Reading')
    return __('{0} of {1} messages read.', [row.messages_read.toLocaleString(), found])
  return __('{0} of {1} messages copied.', [row.messages_written.toLocaleString(), found])
})
const timeLeftText = computed(() => {
  const seconds = latest.value?.seconds_left
  if (!latest.value?.stage) return ''
  if (seconds == null)
    return FILES.includes(latest.value.source)
      ? __('A large archive can take hours.')
      : __('A large account can take hours.')
  if (seconds < 60) return __('Less than a minute left in this step.')
  const minutes = Math.round(seconds / 60)
  if (minutes === 1) return __('About a minute left in this step.')
  if (minutes < 90) return __('About {0} minutes left in this step.', [String(minutes)])
  return __('About {0} hours left in this step.', [String(Math.round(minutes / 60))])
})
const resultTheme = computed(() => {
  if (latest.value?.status === 'Failed') return 'red'
  return latest.value?.status === 'Cancelled' ? 'gray' : 'green'
})
const resultText = computed(() => {
  const row = latest.value
  if (!row) return ''
  if (row.status === 'Cancelled')
    return __('The import was cancelled. What was already copied stays in this account.')
  if (row.status === 'Completed') return completedText(row)
  if (row.failure === 'Provider Refused') return refusedText(row)
  if (row.failure === 'File Refused')
    return __(
      'That file can’t be imported. Upload a .zip, .tgz or .tar.gz archive with only files and folders inside.',
    )
  if (row.failure === 'Incomplete') return incompleteText(row)
  const next = nextText(row, {
    retried: __('Suite will carry on in a few minutes.'),
    resumed: __('Resume to carry on where it stopped.'),
    restarted: __('Start a new import to carry on: what is already here is skipped.'),
  })
  if (row.failure === 'Timed Out') return __('The import ran out of time. {0}', [next])
  return __('The import stopped. {0}', [next])
})

function completedText(row: Row) {
  const copied = listed(row, 'copied')
  const skipped = row.results.reduce((sum, result) => sum + result.skipped, 0).toLocaleString()
  if (!copied)
    return __('Nothing new came from {0}. {1} were already here.', [origin(row), skipped])
  return __('Imported {0} from {1}. {2} were already here.', [copied, origin(row), skipped])
}

function refusedText(row: Row) {
  if (row.source === 'IMAP')
    return __(
      'Couldn’t sign in as {0}. Check the app password, and that IMAP is turned on for the account.',
      [row.email_address],
    )
  return __('Couldn’t sign in as {0}. Check the app password and the server address.', [
    row.email_address,
  ])
}

function incompleteText(row: Row) {
  const next = nextText(row, {
    retried: __('Suite will try again in a few minutes.'),
    resumed: __('Resume to try again.'),
    restarted: __('Start a new import to try again: what is already here is skipped.'),
  })
  const failed = listed(row, 'failed')
  if (!failed) return __('Some of it couldn’t be copied. {0}', [next])
  return __('{0} couldn’t be copied. {1}', [failed, next])
}

function nextText(row: Row, next: { retried: string; resumed: string; restarted: string }) {
  if (row.retries_left) return next.retried
  return row.can_resume ? next.resumed : next.restarted
}

const passwordHelp = computed(() => {
  if (canResume.value && needsPassword.value) return __('Enter it again, or a new one.')
  if (canResume.value) return __('Only needed if it has changed.')
  if (source.provider === 'Gmail')
    return __(
      'Not your Google password: create an app password in your Google Account, under Security.',
    )
  return __('A password made for other apps, not the one you sign in with.')
})

async function start() {
  await startImport.run(
    isFile.value
      ? { account: store.accountId, source: source.source, file: source.file }
      : {
          account: store.accountId,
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
  source.file = ''
  refresh()
}

async function resume() {
  if (!latest.value) return
  await resumeImport.run({ name: latest.value.name, password: source.password || null })
  source.password = ''
  refresh()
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
  refresh()
}
</script>
