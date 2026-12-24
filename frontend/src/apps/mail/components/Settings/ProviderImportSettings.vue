<template>
  <div class="flex flex-col gap-5">
    <Alert
      v-if="isUnavailable"
      :title="__('Importing from another account isn’t available on this server.')"
    />
    <template v-else-if="latest && isRunning">
      <Alert :title="progressText" />
    </template>
    <template v-else>
      <Alert
        v-if="latest"
        :title="resultText"
        :theme="latest.status === 'Failed' ? 'red' : 'green'"
      />
      <FormControl
        v-if="!canResume"
        v-model="source.provider"
        :label="__('Import from')"
        type="select"
        variant="outline"
        :options="PROVIDER_OPTIONS"
        required
      />
      <template v-if="!canResume && source.provider === 'Other'">
        <FormControl
          v-model="source.host"
          :label="__('IMAP server')"
          :description="__('Such as imap.example.com.')"
          variant="outline"
          required
        />
        <FormControl v-model="source.port" :label="__('Port')" type="number" variant="outline" />
      </template>
      <FormControl
        v-if="!canResume"
        v-model="source.email_address"
        :label="__('Email address')"
        type="email"
        variant="outline"
        autocomplete="off"
        required
      />
      <FormControl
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
    <SettingsDialogActions>
      <template v-if="!isUnavailable && !isRunning">
        <Button
          v-if="latest"
          :label="__('Clear')"
          :loading="discardImport.isPending"
          @click="discard()"
        />
        <Button
          v-if="canResume"
          :label="__('Resume import')"
          variant="solid"
          :loading="resumeImport.isPending"
          :disabled="wasRefused && !source.password"
          @click="resume()"
        />
        <Button
          v-else
          :label="__('Start import')"
          variant="solid"
          :loading="startImport.isPending"
          :disabled="!source.email_address || !source.password"
          @click="start()"
        />
      </template>
    </SettingsDialogActions>
  </div>
</template>

<script setup lang="ts">
import { Alert, Button, ErrorMessage, FormControl } from 'frappe-ui'
import { computed, onScopeDispose, reactive } from 'vue'

import { api, useMutation, useQuery, type InputOf } from '@/api'
import { useMailSocket } from '@/apps/mail/socket'
import { userStore } from '@/apps/mail/stores/user'
import SettingsDialogActions from '@/platform/settings/SettingsDialogActions.vue'
import { translate as __ } from '@/platform/translation'

type Source = Omit<InputOf<typeof api.mail.providerImports.start>, 'account'>

const PROVIDER_OPTIONS = [
  { label: 'Gmail', value: 'Gmail' },
  { label: 'iCloud', value: 'iCloud' },
  { label: 'Yahoo', value: 'Yahoo' },
  { label: __('Another mail server'), value: 'Other' },
]

const store = userStore()
const socket = useMailSocket()
const source = reactive<Source>({
  provider: 'Gmail',
  email_address: '',
  password: '',
  host: '',
  port: 993,
})

const imports = useQuery(api.mail.providerImports.list, () =>
  store.accountId ? { account: store.accountId } : false,
)
const startImport = useMutation(api.mail.providerImports.start, { silent: true })
const resumeImport = useMutation(api.mail.providerImports.resume, { silent: true })
const discardImport = useMutation(api.mail.providerImports.delete, { silent: true })

const refresh = () => void imports.refetch().catch(() => {})
socket.on('mail_provider_import_updated', refresh)
onScopeDispose(() => socket.off('mail_provider_import_updated', refresh))

const latest = computed(() => imports.data?.rows[0])
const isUnavailable = computed(() => imports.data?.is_available === false)
const isRunning = computed(() => ['Queued', 'In Progress'].includes(latest.value?.status ?? ''))
const canResume = computed(() => latest.value?.status === 'Failed')
const wasRefused = computed(() => latest.value?.failure === 'Provider Refused')
const failure = computed(
  () => (startImport.error ?? resumeImport.error ?? discardImport.error)?.message,
)

const from = computed(() =>
  latest.value?.provider === 'Other' ? latest.value.email_address : latest.value?.provider,
)
const progressText = computed(() => {
  if (latest.value?.stage === 'Reading')
    return __('Reading your mail from {0}. A large account can take hours.', [from.value ?? ''])
  if (latest.value?.stage === 'Copying') return __('Copying your mail into this account.')
  return __('Your import is waiting to start.')
})
const resultText = computed(() => {
  const row = latest.value
  if (!row) return ''
  if (row.status === 'Completed')
    return __('Imported {0} messages from {1}. {2} were already here.', [
      row.messages_copied.toLocaleString(),
      row.email_address,
      row.messages_skipped.toLocaleString(),
    ])
  if (row.failure === 'Provider Refused')
    return __(
      'Couldn’t sign in as {0}. Check the app password, and that IMAP is turned on for the account.',
      [row.email_address],
    )
  if (row.failure === 'Incomplete')
    return __('{0} messages couldn’t be copied. Resume to try them again.', [
      row.messages_failed.toLocaleString(),
    ])
  if (row.failure === 'Timed Out')
    return __('The import ran out of time. Resume to carry on where it stopped.')
  return __('The import stopped. Resume to carry on where it stopped.')
})
const passwordHelp = computed(() => {
  if (wasRefused.value) return __('Enter it again, or a new one.')
  if (canResume.value) return __('Only needed if it has changed.')
  if (source.provider === 'Gmail')
    return __(
      'Not your Google password: create an app password in your Google Account, under Security.',
    )
  return __('A password made for other apps, not the one you sign in with.')
})

async function start() {
  const custom = source.provider === 'Other'
  await startImport.run({
    account: store.accountId,
    provider: source.provider,
    email_address: source.email_address,
    password: source.password,
    host: custom ? source.host : null,
    port: custom ? Number(source.port) : null,
  })
  source.password = ''
  refresh()
}

async function resume() {
  if (!latest.value) return
  await resumeImport.run({ name: latest.value.name, password: source.password || null })
  source.password = ''
  refresh()
}

async function discard() {
  if (!latest.value) return
  await discardImport.run({ name: latest.value.name })
  refresh()
}
</script>
