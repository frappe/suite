<template>
  <div class="flex h-full justify-center overflow-auto bg-surface-base px-4 pt-16 pb-14 sm:pt-24">
    <div class="flex w-full max-w-sm flex-col gap-7">
      <div class="flex items-center justify-between">
        <SuiteMark :size="32" />
        <Button variant="ghost" :label="__('Sign out')" @click="signOut" />
      </div>

      <div class="enter flex flex-col gap-8">
        <div class="flex flex-col gap-2">
          <h1 class="text-3xl-semibold text-ink-gray-9">{{ __('Secure your account') }}</h1>
          <p class="text-p-base text-ink-gray-6">
            {{
              status.data?.admin_recovery_required
                ? __(
                    'Your Admin reset two-factor authentication. Add a new sign-in method to continue.',
                  )
                : method === 'passkey'
                  ? __(
                      'Your workspace requires two-factor authentication. Add a passkey to sign in with your fingerprint, face or device PIN.',
                    )
                  : __('Scan the code with your authenticator app, then enter the code it shows.')
            }}
          </p>
        </div>

        <Alert
          v-if="browserSupportsWebAuthn && status.data && !status.data.passkey_supported"
          :title="__('Passkeys work on your trusted sign-in address')"
          :description="
            __('Open {0} to add a passkey, or set up an authenticator app here.', [
              status.data.trusted_sign_in_url,
            ])
          "
        />

        <div v-if="method === 'passkey'" class="flex flex-col gap-3">
          <Button
            class="w-full"
            variant="solid"
            size="md"
            icon-left="lucide-fingerprint"
            :label="passkeyBusy ? __('Waiting for your device…') : __('Add passkey')"
            :loading="passkeyBusy"
            @click="enrollPasskey"
          />
          <p v-if="passkeyCancelled" class="text-center text-p-sm text-ink-gray-6">
            {{
              __(
                'No passkey on this device? Use your phone or a security key, or an authenticator app.',
              )
            }}
          </p>
          <Button
            class="w-full"
            :variant="passkeyCancelled ? 'subtle' : 'ghost'"
            size="md"
            :label="__('Use an authenticator app instead')"
            :loading="beginTotp.isPending"
            @click="startTotp"
          />
        </div>

        <Button
          v-else-if="!totpChallenge"
          class="w-full"
          variant="solid"
          size="md"
          :label="__('Set up authenticator app')"
          :loading="beginTotp.isPending"
          @click="startTotp"
        />

        <form v-else class="flex flex-col gap-4" @submit.prevent="finishTotp">
          <TotpEnrollment :challenge="totpChallenge" />
          <FormControl
            v-model="totpCode"
            type="text"
            inputmode="numeric"
            maxlength="6"
            autocomplete="one-time-code"
            :label="__('Six-digit code')"
            variant="outline"
            placeholder="000000"
            autofocus
          />
          <Button
            class="w-full"
            type="submit"
            variant="solid"
            size="md"
            :label="__('Verify and continue')"
            :disabled="totpCode.trim().length < 6"
            :loading="confirmTotp.isPending"
          />
          <Button
            v-if="canUsePasskey"
            class="w-full"
            variant="ghost"
            size="md"
            :label="__('Use a passkey instead')"
            @click="cancelTotp"
          />
        </form>

        <ErrorMessage :message="errorMessage" />
      </div>
    </div>

    <ReauthDialog
      v-model:open="reauthOpen"
      :enrolled="false"
      :has-passkeys="false"
      :passkey-origin-supported="status.data?.passkey_supported"
      @verified="onReauthVerified"
    />

    <RecoveryCodesDialog
      v-model:open="codesOpen"
      :codes="generatedCodes"
      @done="finishEnrollment"
    />
  </div>
</template>

<script setup lang="ts">
import { Alert, Button, ErrorMessage, FormControl } from 'frappe-ui'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'

import { api, useMutation, useQuery } from '@/api'
import ReauthDialog from '@/composition/auth/ReauthDialog.vue'
import RecoveryCodesDialog from '@/composition/auth/RecoveryCodesDialog.vue'
import TotpEnrollment from '@/composition/auth/TotpEnrollment.vue'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'
import {
  createWebAuthnCredential,
  isPasskeyUnavailable,
  isWebAuthnCancelled,
  isWebAuthnSupported,
} from '@/platform/webauthn'
import SuiteMark from '@/shell/SuiteMark.vue'

const router = useRouter()
const session = useSession()

const status = useQuery(api.suite.security.getStatus)
const beginRegister = useMutation(api.suite.security.beginPasskeyRegister, { silent: true })
const finishRegister = useMutation(api.suite.security.finishPasskeyRegister, { silent: true })
const beginTotp = useMutation(api.suite.security.beginTotpSetup, { silent: true })
const confirmTotp = useMutation(api.suite.security.confirmTotpSetup, { silent: true })

const passkeyBusy = ref(false)
const passkeyCancelled = ref(false)
const totpChallenge = ref<{
  challenge_id: string
  secret: string
  qr_svg_data_uri: string
} | null>(null)
const totpCode = ref('')
const errorMessage = ref('')
const reauthOpen = ref(false)
const pendingAction = ref<(() => Promise<void>) | null>(null)
const codesOpen = ref(false)
const generatedCodes = ref<string[]>([])

const browserSupportsWebAuthn = isWebAuthnSupported()
const canUsePasskey = computed(
  () => browserSupportsWebAuthn && status.data?.passkey_supported !== false,
)
const method = computed(() => (totpChallenge.value || !canUsePasskey.value ? 'totp' : 'passkey'))

async function runWithFreshProof(action: () => Promise<void>) {
  errorMessage.value = ''
  try {
    await action()
  } catch (error) {
    if (error instanceof TransportError && error.type === 'FreshProofRequired') {
      pendingAction.value = action
      reauthOpen.value = true
      return
    }
    if (isWebAuthnCancelled(error) || isPasskeyUnavailable(error)) {
      passkeyCancelled.value = true
      return
    }
    errorMessage.value = error instanceof Error ? error.message : __('Could not complete setup')
  }
}

async function onReauthVerified() {
  const action = pendingAction.value
  pendingAction.value = null
  if (action) await runWithFreshProof(action)
}

async function enrollPasskey() {
  if (passkeyBusy.value) return
  passkeyCancelled.value = false
  await runWithFreshProof(async () => {
    passkeyBusy.value = true
    try {
      const start = await beginRegister.run({ mode: 'passkey' })
      const credential = await createWebAuthnCredential(start.options)
      const result = await finishRegister.run({
        challenge_id: start.challenge_id,
        credential,
      })
      handleEnrolled(result.recovery_codes)
    } finally {
      passkeyBusy.value = false
    }
  })
}

async function startTotp() {
  await runWithFreshProof(async () => {
    const start = await beginTotp.run({})
    totpChallenge.value = start
    totpCode.value = ''
  })
}

function cancelTotp() {
  totpChallenge.value = null
  totpCode.value = ''
  errorMessage.value = ''
}

async function finishTotp() {
  if (!totpChallenge.value || totpCode.value.trim().length < 6) return
  const challengeId = totpChallenge.value.challenge_id
  await runWithFreshProof(async () => {
    const result = await confirmTotp.run({
      challenge_id: challengeId,
      code: totpCode.value.trim(),
    })
    totpChallenge.value = null
    handleEnrolled(result.recovery_codes)
  })
}

function handleEnrolled(codes: readonly string[] | null) {
  if (codes && codes.length > 0) {
    generatedCodes.value = [...codes]
    codesOpen.value = true
    return
  }
  void finishEnrollment()
}

async function finishEnrollment() {
  await session.refresh()
  await router.replace('/home')
}

async function signOut() {
  await session.logout()
  window.location.assign('/login')
}
</script>

<style scoped>
.enter {
  animation: enter 0.5s cubic-bezier(0.16, 1, 0.3, 1) both;
}
@keyframes enter {
  from {
    opacity: 0;
    transform: translateY(6px);
    filter: blur(2px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .enter {
    animation: none;
  }
}
</style>
