<template>
  <SettingsTabHeader :title="__('Security')" />
  <SettingsTabContent>
    <div class="flex flex-col gap-10">
      <Alert
        v-if="status.data?.state === 'in_grace' && status.data.grace_deadline"
        theme="amber"
        :title="__('Two-factor authentication required')"
        :description="
          __('Your organization requires two-factor authentication by {0}.', [
            formatDate(status.data.grace_deadline),
          ])
        "
      />
      <Alert
        v-else-if="status.data && !status.data.passkey_supported && browserSupportsWebAuthn"
        :title="__('Passkeys are unavailable on this address')"
        :description="
          __('Passkeys can only be added on this workspace’s trusted sign-in address: {0}', [
            status.data.trusted_sign_in_url,
          ])
        "
      />

      <div ref="twoFactorSection">
        <SettingsSection :title="__('Two-factor authentication')">
          <template v-if="status.data" #actions>
            <Badge
              :label="status.data.enrolled ? __('On') : __('Off')"
              :theme="status.data.enrolled ? 'green' : 'gray'"
            />
          </template>
          <p class="mt-1 text-p-base text-ink-gray-6">
            {{
              status.data?.subject_to_policy
                ? __('Required by your workspace.')
                : __('Ask for a second step when you sign in.')
            }}
          </p>
          <div class="mt-1.5 divide-y divide-outline-gray-1">
            <div ref="passkeysSection">
              <SettingsRow
                :title="__('Passkeys and security keys')"
                :description="__('Fingerprint, face, device PIN or a hardware key.')"
              >
                <Dropdown v-if="canUsePasskey" :options="addKeyOptions" align="end">
                  <Button
                    icon-left="lucide-plus"
                    icon-right="lucide-chevron-down"
                    :label="__('Add')"
                    :loading="registerBusy"
                    :aria-label="__('Add a passkey or security key')"
                  />
                </Dropdown>
              </SettingsRow>
              <div v-if="status.data?.credentials.length" class="pb-2 pl-6">
                <SettingsListRow
                  v-for="cred in status.data.credentials"
                  :key="cred.name"
                  :title="cred.label"
                  :options="credentialOptions(cred)"
                  :openable="false"
                  class="mr-0 pr-0"
                >
                  <span class="flex min-w-0 flex-1 items-center gap-3 py-1.5">
                    <span
                      :class="cred.is_passkey ? 'lucide-fingerprint' : 'lucide-key-round'"
                      class="size-4 shrink-0 text-ink-gray-5"
                      aria-hidden="true"
                    />
                    <span class="truncate text-base text-ink-gray-8">{{ cred.label }}</span>
                    <span class="truncate text-p-sm text-ink-gray-5">{{
                      credentialMeta(cred)
                    }}</span>
                  </span>
                </SettingsListRow>
              </div>
            </div>
            <SettingsRow :title="__('Authenticator app')" :description="totpDescription">
              <div class="flex items-center gap-2">
                <Button
                  v-if="status.data?.totp_enabled"
                  variant="ghost"
                  theme="red"
                  :label="__('Remove')"
                  :aria-label="__('Remove authenticator app')"
                  @click="removeTotp"
                />
                <Button
                  :label="status.data?.totp_enabled ? __('Replace') : __('Set up')"
                  :aria-label="
                    status.data?.totp_enabled
                      ? __('Replace authenticator app')
                      : __('Set up authenticator app')
                  "
                  :loading="beginTotp.isPending"
                  @click="startTotpSetup"
                />
              </div>
            </SettingsRow>
            <SettingsRow :title="__('Recovery codes')" :description="recoveryDescription">
              <Button
                v-if="status.data?.enrolled"
                :label="__('Regenerate')"
                :loading="regenerateCodes.isPending"
                @click="regenerateRecoveryCodes"
              />
            </SettingsRow>
            <SettingsRow
              v-if="status.data?.enrolled && !status.data.subject_to_policy"
              :title="__('Turn off two-factor authentication')"
              :description="__('Removes every method and recovery code from your account.')"
            >
              <Button theme="red" :label="__('Turn off')" @click="turnOffMfa" />
            </SettingsRow>
          </div>
        </SettingsSection>
      </div>

      <div ref="sessionsSection">
        <SettingsSection :title="__('Active sessions')">
          <template v-if="hasOtherSessions" #actions>
            <Button
              variant="subtle"
              :label="__('Sign out others')"
              :aria-label="__('Sign out other sessions')"
              :loading="revokeSessions.isPending"
              @click="signOutOtherSessions"
            />
          </template>
          <p class="mt-1 text-p-base text-ink-gray-6">
            {{ __('Devices currently signed in to your account.') }}
          </p>
          <div v-if="status.data?.sessions.length" class="mt-3">
            <div
              v-for="item in status.data.sessions"
              :key="item.sid"
              class="-mx-2 flex items-center gap-3 rounded-4 px-3 max-sm:-mx-4 max-sm:px-4"
            >
              <span class="flex min-w-0 flex-1 items-center gap-3 py-2 max-sm:py-3">
                <span
                  class="lucide-monitor-smartphone size-4 shrink-0 text-ink-gray-6"
                  aria-hidden="true"
                />
                <span class="flex min-w-0 flex-1 flex-col">
                  <span class="flex min-w-0 items-center gap-2">
                    <span class="truncate text-base text-ink-gray-8">{{ item.device }}</span>
                    <Badge
                      v-if="item.is_current"
                      :label="__('This device')"
                      size="sm"
                      class="shrink-0"
                    />
                  </span>
                  <span class="truncate text-p-sm text-ink-gray-5">
                    {{ __('Last active {0}', [formatDate(item.last_active)]) }}
                  </span>
                </span>
              </span>
              <Button
                v-if="!item.is_current"
                variant="ghost"
                :label="__('Sign out')"
                :aria-label="__('Sign out {0}', [item.device])"
                @click="signOutSession(item.sid)"
              />
            </div>
          </div>
        </SettingsSection>
      </div>
    </div>

    <Dialog
      :open="!!totpChallenge"
      :title="__('Set up authenticator app')"
      size="md"
      @update:open="(next) => !next && closeTotpSetup()"
    >
      <form v-if="totpChallenge" class="flex flex-col gap-6" @submit.prevent="confirmTotpSetup">
        <TotpEnrollment :challenge="totpChallenge" />
        <FormControl
          v-model="totpCode"
          type="text"
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="6"
          :label="__('Six-digit code')"
          variant="outline"
          placeholder="000000"
          autofocus
        />
        <ErrorMessage :message="actionError" />
      </form>
      <template #actions>
        <div class="flex justify-end gap-2">
          <Button :label="__('Cancel')" @click="closeTotpSetup" />
          <Button
            :label="__('Verify')"
            variant="solid"
            :disabled="totpCode.trim().length < 6"
            :loading="confirmTotp.isPending"
            @click="confirmTotpSetup"
          />
        </div>
      </template>
    </Dialog>

    <ReauthDialog
      v-model:open="reauthOpen"
      :enrolled="!!status.data?.enrolled"
      :has-passkeys="(status.data?.credentials.length ?? 0) > 0"
      :passkey-origin-supported="status.data?.passkey_supported"
      @verified="onReauthVerified"
    />

    <RecoveryCodesDialog v-model:open="codesOpen" :codes="generatedCodes" />
  </SettingsTabContent>
</template>

<script setup lang="ts">
import { Alert, Badge, Button, Dialog, ErrorMessage, FormControl, SettingsRow } from 'frappe-ui'
import { computed, ref, useTemplateRef } from 'vue'

import { api, useMutation, useQuery } from '@/api'
import ReauthDialog from '@/composition/auth/ReauthDialog.vue'
import RecoveryCodesDialog from '@/composition/auth/RecoveryCodesDialog.vue'
import TotpEnrollment from '@/composition/auth/TotpEnrollment.vue'
import { confirm, Dropdown, prompt, toast } from '@/platform/feedback'
import { onSettingsSectionAsked } from '@/platform/settings'
import SettingsListRow from '@/platform/settings/SettingsListRow.vue'
import SettingsSection from '@/platform/settings/SettingsSection.vue'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'
import {
  createWebAuthnCredential,
  isPasskeyUnavailable,
  isWebAuthnCancelled,
  isWebAuthnSupported,
} from '@/platform/webauthn'
import SettingsTabContent from '@/shell/settings/SettingsTabContent.vue'
import SettingsTabHeader from '@/shell/settings/SettingsTabHeader.vue'

const status = useQuery(api.suite.security.getStatus)

const beginRegister = useMutation(api.suite.security.beginPasskeyRegister, { silent: true })
const finishRegister = useMutation(api.suite.security.finishPasskeyRegister, { silent: true })
const renameCred = useMutation(api.suite.security.renameCredential)
const removeFactor = useMutation(api.suite.security.removeFactor, { silent: true })
const beginTotp = useMutation(api.suite.security.beginTotpSetup, { silent: true })
const confirmTotp = useMutation(api.suite.security.confirmTotpSetup, { silent: true })
const regenerateCodes = useMutation(api.suite.security.regenerateRecoveryCodes, { silent: true })
const revokeSessions = useMutation(api.suite.security.revokeSessions)

const browserSupportsWebAuthn = isWebAuthnSupported()
const canUsePasskey = computed(
  () => browserSupportsWebAuthn && status.data?.passkey_supported !== false,
)
const hasOtherSessions = computed(
  () => (status.data?.sessions.filter((item) => !item.is_current).length ?? 0) > 0,
)

const totpDescription = computed(() => {
  if (status.data?.totp_enabled) return __('Six-digit codes from your authenticator app.')
  if (status.data?.frappe_totp_enabled) return __('Using your existing Frappe authenticator.')
  return __('Use six-digit codes from an app such as 1Password or Google Authenticator.')
})
const recoveryDescription = computed(() =>
  status.data?.enrolled
    ? __('{0} single-use codes remaining.', [status.data.recovery_codes_remaining])
    : __('Generated automatically when you add your first method.'),
)

const passkeysSection = useTemplateRef<HTMLElement>('passkeysSection')
const twoFactorSection = useTemplateRef<HTMLElement>('twoFactorSection')
const sessionsSection = useTemplateRef<HTMLElement>('sessionsSection')
function reveal(element: HTMLElement | null) {
  element?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
onSettingsSectionAsked(
  () => 'account.security.passkeys',
  () => reveal(passkeysSection.value),
)
onSettingsSectionAsked(
  () => 'account.security.two-factor',
  () => reveal(twoFactorSection.value),
)
onSettingsSectionAsked(
  () => 'account.security.sessions',
  () => reveal(sessionsSection.value),
)

const registerBusy = ref(false)
const actionError = ref('')

const addKeyOptions = [
  {
    label: __('Passkey'),
    icon: 'lucide-fingerprint',
    onClick: () => registerNewKey('passkey'),
  },
  {
    label: __('Security key'),
    icon: 'lucide-key-round',
    onClick: () => registerNewKey('security_key'),
  },
]

const totpChallenge = ref<{
  challenge_id: string
  secret: string
  qr_svg_data_uri: string
} | null>(null)
const totpCode = ref('')

const reauthOpen = ref(false)
const pendingAction = ref<(() => Promise<void>) | null>(null)
const codesOpen = ref(false)
const generatedCodes = ref<string[]>([])

async function runProtected(action: () => Promise<void>) {
  actionError.value = ''
  try {
    await action()
  } catch (error) {
    if (error instanceof TransportError && error.type === 'FreshProofRequired') {
      pendingAction.value = action
      reauthOpen.value = true
      return
    }
    if (!isWebAuthnCancelled(error)) {
      const msg = isPasskeyUnavailable(error)
        ? __('This device can’t save a passkey. Try your phone or a security key.')
        : error instanceof Error
          ? error.message
          : __('Could not complete security action')
      actionError.value = msg
      toast.error(msg)
    }
  }
}

async function onReauthVerified() {
  const action = pendingAction.value
  pendingAction.value = null
  if (action) await runProtected(action)
}

function credentialOptions(cred: { name: string; label: string }) {
  return [
    {
      label: __('Rename'),
      icon: 'lucide-pencil',
      onClick: () => renameCredential(cred),
    },
    {
      label: __('Remove'),
      icon: 'lucide-trash-2',
      theme: 'red' as const,
      onClick: () => deleteCredential(cred),
    },
  ]
}

async function registerNewKey(mode: 'passkey' | 'security_key') {
  if (registerBusy.value) return
  await runProtected(async () => {
    registerBusy.value = true
    try {
      const start = await beginRegister.run({ mode })
      const credential = await createWebAuthnCredential(start.options)
      const result = await finishRegister.run({
        challenge_id: start.challenge_id,
        credential,
      })
      toast.success(__('Added {0}', [result.credential.label]))
      if (result.recovery_codes && result.recovery_codes.length > 0) {
        generatedCodes.value = [...result.recovery_codes]
        codesOpen.value = true
      }
    } finally {
      registerBusy.value = false
    }
  })
}

async function renameCredential(cred: { name: string; label: string }) {
  const values = await prompt({
    title: __('Rename sign-in method'),
    confirmLabel: __('Save'),
    fields: [{ name: 'label', label: __('Name'), type: 'text', defaultValue: cred.label }],
  })
  const raw = values?.label
  const nextLabel = typeof raw === 'string' ? raw.trim() : ''
  if (!nextLabel || nextLabel === cred.label) return
  await renameCred.run({ credential: cred.name, label: nextLabel })
  toast.success(__('Name updated'))
}

async function deleteCredential(cred: { name: string; label: string }) {
  const confirmed = await confirm({
    title: __('Remove sign-in method'),
    message: __('Remove “{0}”? It will stop working immediately.', [cred.label]),
    confirmLabel: __('Remove'),
    destructive: true,
  })
  if (!confirmed) return
  await runProtected(async () => {
    await removeFactor.run({ kind: 'credential', credential: cred.name })
    toast.success(__('Sign-in method removed'))
  })
}

async function startTotpSetup() {
  await runProtected(async () => {
    const start = await beginTotp.run({})
    totpCode.value = ''
    totpChallenge.value = start
  })
}

function closeTotpSetup() {
  totpChallenge.value = null
  totpCode.value = ''
  actionError.value = ''
}

async function confirmTotpSetup() {
  if (!totpChallenge.value || totpCode.value.trim().length < 6) return
  const challengeId = totpChallenge.value.challenge_id
  await runProtected(async () => {
    const result = await confirmTotp.run({
      challenge_id: challengeId,
      code: totpCode.value.trim(),
    })
    closeTotpSetup()
    toast.success(__('Authenticator app enabled'))
    if (result.recovery_codes && result.recovery_codes.length > 0) {
      generatedCodes.value = [...result.recovery_codes]
      codesOpen.value = true
    }
  })
}

async function removeTotp() {
  const confirmed = await confirm({
    title: __('Remove authenticator app'),
    message: __('Stop using your authenticator app for sign-in?'),
    confirmLabel: __('Remove'),
    destructive: true,
  })
  if (!confirmed) return
  await runProtected(async () => {
    await removeFactor.run({ kind: 'totp' })
    toast.success(__('Authenticator app removed'))
  })
}

async function regenerateRecoveryCodes() {
  const confirmed = await confirm({
    title: __('Generate new recovery codes'),
    message: __('All previously saved recovery codes will stop working immediately.'),
    confirmLabel: __('Generate'),
  })
  if (!confirmed) return
  await runProtected(async () => {
    const result = await regenerateCodes.run({})
    generatedCodes.value = [...result.recovery_codes]
    codesOpen.value = true
  })
}

async function turnOffMfa() {
  const confirmed = await confirm({
    title: __('Turn off two-factor authentication'),
    message: __(
      'This removes all passkeys, security keys, authenticator setup, and recovery codes, and signs out all other sessions.',
    ),
    confirmLabel: __('Turn off'),
    destructive: true,
  })
  if (!confirmed) return
  await runProtected(async () => {
    await removeFactor.run({ kind: 'all' })
    toast.success(__('Two-factor authentication turned off'))
  })
}

async function signOutSession(sid: string) {
  await revokeSessions.run({ session_id: sid })
  toast.success(__('Session signed out'))
}

async function signOutOtherSessions() {
  await revokeSessions.run({})
  toast.success(__('Other sessions signed out'))
}

function formatDate(value: string): string {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

function credentialMeta(cred: { created_at: string; last_used_at?: string | null }) {
  return cred.last_used_at
    ? __('Added {0} · Last used {1}', [formatDate(cred.created_at), formatDate(cred.last_used_at)])
    : __('Added {0} · Never used', [formatDate(cred.created_at)])
}
</script>
