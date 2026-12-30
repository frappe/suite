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
        <FormControl
          v-if="signInOptions.length > 1"
          v-model="source.authentication"
          :label="__('Sign in with')"
          type="select"
          variant="outline"
          :options="signInOptions"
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
        <p v-else-if="signsInThere" class="text-p-sm text-ink-gray-6">
          {{
            isSigningIn
              ? __('Finish signing in in the window that opened. Your import starts once you have.')
              : __('A window opens for you to sign in to {0}. Your import starts once you have.', [
                  source.provider,
                ])
          }}
        </p>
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
        <FormControl
          v-if="canActAs"
          v-model="source.act_as"
          :label="__('Mailbox to import')"
          :description="__('Only when the password is a master user’s: the mailbox it is to read.')"
          variant="outline"
          autocomplete="off"
        />
        <template v-if="usesOwnClient">
          <FormControl
            v-model="client.authorization_url"
            :label="__('Authorization URL')"
            :description="__('Where your provider signs people in. Starts with https://.')"
            variant="outline"
            required
          />
          <FormControl
            v-model="client.token_url"
            :label="__('Token URL')"
            :description="__('Where your provider hands out tokens. Starts with https://.')"
            variant="outline"
            required
          />
          <FormControl
            v-model="client.client_id"
            :label="__('Client ID')"
            :description="
              __('Of an OAuth client at your provider that sends people back to {0}', [
                listing.redirect_uri,
              ])
            "
            variant="outline"
            autocomplete="off"
            required
          />
          <FormControl
            v-model="client.client_secret"
            :label="__('Client secret')"
            :description="__('Leave empty if the client has none.')"
            type="password"
            variant="outline"
            autocomplete="off"
          />
          <FormControl
            v-model="client.scope"
            :label="__('Scopes')"
            :description="
              __(
                'With a space between them. Include the one that keeps an app signed in, such as offline_access.',
              )
            "
            variant="outline"
          />
        </template>
      </div>
      <SettingsFileField
        v-if="signIn === 'Service Account' && !running"
        :key="`key:${source.source}:${source.provider}:${starts}:${latest?.name}`"
        :label="__('Service account key')"
        :description="secretHelp"
        accept=".json,application/json"
        :upload="readKey"
      />
      <FormControl
        v-else-if="takesPassword && !running"
        v-model="source.password"
        :label="signIn === 'Access Token' ? __('Access token') : __('App password')"
        type="password"
        variant="outline"
        autocomplete="off"
        :required="!isResuming"
      >
        <template #description>
          {{ secretHelp }}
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
        v-else-if="source.authentication === 'OAuth' && !isFile"
        :label="signInLabel('OAuth', source.provider)"
        variant="solid"
        :loading="beginSignIn.isPending"
        :disabled="!canStart"
        @click="startSignIn()"
      />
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
import { uploadArchive } from '@/apps/mail/client/accountImportUpload'
import GmailLogo from '@/apps/mail/components/Icons/GmailLogo.vue'
import ICloudLogo from '@/apps/mail/components/Icons/ICloudLogo.vue'
import OutlookLogo from '@/apps/mail/components/Icons/OutlookLogo.vue'
import YahooLogo from '@/apps/mail/components/Icons/YahooLogo.vue'
import { useMailSocket } from '@/apps/mail/socket'
import { userStore } from '@/apps/mail/stores/user'
import {
  accountName,
  describeFailure,
  describeProgress,
  describeSecret,
  signInLabel,
  SOURCE_OPTIONS,
} from '@/apps/mail/utils/accountImports'
import { confirm, failureText } from '@/platform/feedback'
import { LoadFailed } from '@/platform/load-failed'
import SettingsDialogActions from '@/platform/settings/SettingsDialogActions.vue'
import SettingsFileField from '@/platform/settings/SettingsFileField.vue'
import { translate as __ } from '@/platform/translation'

type Source = Required<Omit<InputOf<typeof api.mail.accountImports.start>, 'account'>>
type Provider = Source['provider']

const store = userStore()
const socket = useMailSocket()
const accountId = ref(store.accountId || store.userResource.data?.accounts[0]?.id || '')
const uploaded = ref(0)
const uploading = ref(false)
const isStartingOver = ref(false)
const starts = ref(0)
const isSigningIn = ref(false)
const source = reactive<Source>({
  source: 'IMAP',
  provider: 'Other',
  authentication: 'Password',
  email_address: '',
  act_as: '',
  password: '',
  host: '',
  port: null,
  url: '',
  upload_id: '',
})
const client = reactive({
  authorization_url: '',
  token_url: '',
  client_id: '',
  client_secret: '',
  scope: '',
})

const imports = useQuery(api.mail.accountImports.list, () =>
  accountId.value ? { account: accountId.value } : false,
)
const startImport = useMutation(api.mail.accountImports.start, { silent: true })
const resumeImport = useMutation(api.mail.accountImports.resume, { silent: true })
const cancelImport = useMutation(api.mail.accountImports.cancel, { silent: true })
const beginSignIn = useMutation(api.mail.accountImports.signIn, { silent: true })

const lastListing = shallowRef<OutputOf<typeof api.mail.accountImports.list>>()
watch(
  () => imports.data,
  (data) => {
    if (data) lastListing.value = data
  },
  { immediate: true },
)
const listing = computed(() => imports.data ?? lastListing.value)

const refresh = () => void imports.refetch().catch(() => {})
socket.on('account_import_updated', refresh)
onScopeDispose(() => socket.off('account_import_updated', refresh))

const accounts = computed(() => store.userResource.data?.accounts ?? [])
const nameOf = (id: string) => accountName(accounts.value, id)
const accountOptions = computed(() =>
  accounts.value.map((account) => ({ label: nameOf(account.id), value: account.id })),
)
const presets = computed(() => listing.value?.sources ?? [])
const preset = computed(() => presets.value.find((option) => option.source === source.source))
const sourceOptions = computed(() =>
  SOURCE_OPTIONS.filter((option) => presets.value.some((known) => known.source === option.value)),
)
watch(
  () => preset.value?.source,
  (kind) => {
    if (!kind) return
    source.provider = preset.value?.providers[0]?.provider ?? 'Other'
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
  () =>
    Boolean(signIn.value && signIn.value !== 'OAuth') &&
    (wasRefused.value || latest.value?.retries_left === 0),
)
const refusal = computed(() => {
  const error = startImport.error ?? beginSignIn.error ?? resumeImport.error ?? cancelImport.error
  return error ? failureText(error) : undefined
})
watch(isRunning, (running) => {
  if (!running) cancelImport.reset()
})
watch([() => latest.value?.name, () => latest.value?.status], () => {
  isStartingOver.value = false
  isSigningIn.value = false
})
watch([isResuming, accountId, () => latest.value?.name], () => (source.password = ''))
watch(accountId, () => {
  for (const mutation of [startImport, beginSignIn, resumeImport, cancelImport]) mutation.reset()
  refresh()
})

const isFile = computed(() => preset.value?.is_upload === true)
const signIns = computed(() => {
  const named = preset.value?.providers.find((option) => option.provider === source.provider)
  return named?.authentications ?? preset.value?.authentications ?? []
})
watch(
  () => [source.source, source.provider, ...signIns.value].join(),
  () => (source.authentication = signIns.value[0] ?? 'Password'),
  { immediate: true },
)
watch(
  () => source.authentication,
  () => {
    source.password = ''
    isSigningIn.value = false
  },
)
const signInOptions = computed(() =>
  signIns.value.map((value) => ({ label: signInLabel(value, source.provider), value })),
)
const signIn = computed(() => {
  if (isResuming.value && latest.value)
    return latest.value.is_upload ? undefined : latest.value.authentication
  return isFile.value ? undefined : source.authentication
})
const takesPassword = computed(() => signIn.value === 'Password' || signIn.value === 'Access Token')
const signsInThere = computed(() => source.authentication === 'OAuth' && !isOwnServer.value)
const usesOwnClient = computed(() => source.authentication === 'OAuth' && isOwnServer.value)
const canActAs = computed(() => source.authentication === 'Password' && needsHost.value)
const LOGOS: Partial<Record<Provider, Component>> = {
  Gmail: GmailLogo,
  Outlook: OutlookLogo,
  iCloud: ICloudLogo,
  Yahoo: YahooLogo,
}
const providerOptions = computed(() => {
  const named = (preset.value?.providers ?? []).map(({ provider }) => ({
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
const googleHint = computed(() => {
  const isDav = source.source === 'CalDAV' || source.source === 'CardDAV'
  if (!isDav || preset.value?.providers.some((option) => option.provider === 'Gmail'))
    return undefined
  return source.source === 'CalDAV'
    ? __('To bring calendars from Google, import a Google Takeout archive.')
    : __('To bring contacts from Google, import a Google Takeout archive.')
})
const canStart = computed(() => {
  if (!imports.data) return false
  if (isFile.value) return Boolean(source.upload_id) && !uploading.value
  if (needsHost.value && !source.host) return false
  if (needsUrl.value && !source.url) return false
  if (signsInThere.value) return true
  if (!source.email_address) return false
  if (usesOwnClient.value)
    return Boolean(client.authorization_url && client.token_url && client.client_id)
  return Boolean(source.password)
})
const fileHelp = computed(() =>
  source.source === 'Maildir'
    ? __('A .zip, .tgz or .tar.gz file of a Maildir folder.')
    : __(
        'The .zip or .tgz file from Google Takeout, or a Suite export, with your mail, calendars, contacts and filters.',
      ),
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

const PASSWORD_GUIDES: Partial<Record<Provider, string>> = {
  Gmail: 'https://support.google.com/accounts/answer/185833',
  iCloud: 'https://support.apple.com/en-us/102654',
  Yahoo: 'https://help.yahoo.com/kb/SLN15241.html',
}
const secretHelp = computed(() => {
  if (!signIn.value) return ''
  if (isResuming.value && signIn.value === 'Service Account')
    return needsPassword.value
      ? __('Choose the key again, or a new one.')
      : __('Only needed if it has changed.')
  if (isResuming.value && needsPassword.value) return __('Enter it again, or a new one.')
  if (isResuming.value) return __('Only needed if it has changed.')
  return describeSecret(signIn.value, source.provider)
})
const passwordGuide = computed(() =>
  isResuming.value || signIn.value !== 'Password' ? undefined : PASSWORD_GUIDES[source.provider],
)

async function readKey(file: File) {
  source.password = ''
  source.password = await file.text()
}

async function start() {
  await startImport.run(
    isFile.value
      ? { account: accountId.value, source: source.source, upload_id: source.upload_id }
      : {
          account: accountId.value,
          source: source.source,
          provider: source.provider,
          authentication: source.authentication,
          email_address: source.email_address,
          act_as: canActAs.value && source.act_as ? source.act_as : null,
          password: source.password,
          ...ownServer(),
        },
  )
  source.password = ''
  source.upload_id = ''
  starts.value += 1
}

function ownServer() {
  return {
    host: needsHost.value ? source.host : null,
    port: needsHost.value ? Number(source.port) : null,
    url: needsUrl.value ? source.url : null,
  }
}

/** The sign-in opens in a window of its own, opened before the request so no browser blocks it:
 *  this one stays on the import, and follows it once the person has signed in. */
async function startSignIn() {
  const opened = window.open('', '_blank')
  try {
    const asked = {
      account: accountId.value,
      source: source.source,
      provider: source.provider,
      email_address: signsInThere.value ? null : source.email_address,
      ...ownServer(),
    }
    const { authorize_url: address } = await beginSignIn.run(
      usesOwnClient.value ? { ...asked, ...client } : asked,
    )
    if (!opened) {
      window.location.assign(address)
      return
    }
    opened.opener = null
    opened.location.replace(address)
    isSigningIn.value = true
    client.client_secret = ''
  } catch (error) {
    opened?.close()
    throw error
  }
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
