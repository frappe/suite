<template>
  <Dialog v-model:open="open" :title="__('Confirm it’s you')" size="sm" icon="lucide-key-round">
    <div class="flex flex-col gap-5">
      <p class="text-p-base text-ink-gray-6">
        {{ __('Verify your identity before changing account security.') }}
      </p>

      <template v-if="canUsePasskey">
        <Button
          class="w-full"
          variant="solid"
          size="md"
          icon-left="lucide-fingerprint"
          :label="__('Verify with passkey')"
          :loading="passkeyBusy"
          @click="verifyWithPasskey"
        />
      </template>

      <div v-if="providers.length" class="flex flex-col gap-2">
        <Button
          v-for="provider in providers"
          :key="provider.name"
          class="w-full"
          size="md"
          :variant="canUsePasskey ? 'outline' : 'solid'"
          :label="__('Sign in again with {0}', [provider.provider_name])"
          :loading="leaving"
          @click="signInAgain(provider.name)"
        />
        <p class="text-center text-p-sm text-ink-gray-5">
          {{ __('You’ll come back here to finish.') }}
        </p>
      </div>

      <div
        v-if="hasPassword && (canUsePasskey || providers.length)"
        class="flex items-center gap-3 text-sm text-ink-gray-5"
        role="separator"
      >
        <span class="h-px flex-1 bg-outline-gray-2" aria-hidden="true" />
        {{ __('or use your password') }}
        <span class="h-px flex-1 bg-outline-gray-2" aria-hidden="true" />
      </div>

      <form
        v-if="hasPassword"
        :id="formId"
        class="flex flex-col gap-4"
        @submit.prevent="verifyWithPassword"
      >
        <FormControl
          v-model="password"
          type="password"
          :label="__('Password')"
          autocomplete="current-password"
          variant="outline"
          :autofocus="!providers.length"
        />
        <FormControl
          v-if="enrolled && factor === 'totp'"
          v-model="totpCode"
          type="text"
          inputmode="numeric"
          :label="__('Authenticator code')"
          autocomplete="one-time-code"
          variant="outline"
          placeholder="000000"
        />
        <FormControl
          v-if="enrolled && factor === 'recovery'"
          v-model="recoveryCode"
          type="text"
          :label="__('Recovery code')"
          autocomplete="off"
          variant="outline"
        />
        <Button
          v-if="enrolled && hasAuthenticator"
          class="self-start"
          variant="ghost"
          size="sm"
          :label="
            factor === 'totp'
              ? __('Use a recovery code instead')
              : __('Use an authenticator code instead')
          "
          @click="useRecoveryCode = !useRecoveryCode"
        />
      </form>

      <p
        v-if="status.data && !hasPassword && !canUsePasskey && !providers.length"
        class="text-p-base text-ink-gray-6"
      >
        {{
          __(
            'Sign out and sign in again, then make this change within five minutes. If you’re still asked to confirm, contact your admin.',
          )
        }}
      </p>
      <ErrorMessage :message="localError || status.error?.message" />
    </div>
    <template #actions>
      <div class="flex justify-end gap-2">
        <Button :label="__('Cancel')" @click="open = false" />
        <Button
          v-if="hasPassword"
          type="submit"
          :form="formId"
          :label="__('Confirm')"
          :variant="canUsePasskey || providers.length ? 'subtle' : 'solid'"
          :disabled="!password"
          :loading="passwordBusy"
        />
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { Button, Dialog, ErrorMessage, FormControl } from 'frappe-ui'
import { computed, ref, useId, watch } from 'vue'

import { api, client, useMutation, useQuery } from '@/api'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import { getWebAuthnAssertion, isWebAuthnCancelled, isWebAuthnSupported } from '@/platform/webauthn'
import { forgetSignInAgain, leaveToSignInAgain, pageToReturnTo } from '@/shell/settings/signInAgain'

const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{
  enrolled: boolean
  hasPasskey?: boolean
  hasAuthenticator?: boolean
  keepsPage?: boolean
}>()
const emit = defineEmits<{ verified: [] }>()

const formId = `reauth-${useId()}`
const password = ref('')
const totpCode = ref('')
const recoveryCode = ref('')
const localError = ref('')
const passkeyBusy = ref(false)
const passwordBusy = ref(false)

const leaving = ref(false)

const session = useSession()
const status = useQuery(api.suite.security.getStatus)
const canUsePasskey = computed(() => props.hasPasskey && isWebAuthnSupported())
const hasPassword = computed(() => status.data?.has_password === true)
const providers = computed(() =>
  props.keepsPage && hasPassword.value ? [] : (status.data?.sign_in_providers ?? []),
)

const useRecoveryCode = ref(false)
const factor = computed(() =>
  props.hasAuthenticator && !useRecoveryCode.value ? 'totp' : 'recovery',
)

const beginWebAuthn = useMutation(api.suite.security.beginReauthWebAuthn, { silent: true })
const reauthMutation = useMutation(api.suite.security.reauthVerify, { silent: true })

watch(open, (isOpen) => {
  if (isOpen) {
    password.value = ''
    totpCode.value = ''
    recoveryCode.value = ''
    useRecoveryCode.value = false
    localError.value = ''
    leaving.value = false
  }
})

useEventListener(window, 'pageshow', (event) => {
  if (!event.persisted) return
  leaving.value = false
  forgetSignInAgain()
})

async function verifyWithPasskey() {
  localError.value = ''
  passkeyBusy.value = true
  try {
    const start = await beginWebAuthn.run({})
    const assertion = await getWebAuthnAssertion(start.options)
    await reauthMutation.run({
      method: 'webauthn',
      challenge_id: start.challenge_id,
      credential: assertion,
    })
    open.value = false
    emit('verified')
  } catch (error) {
    if (!isWebAuthnCancelled(error)) {
      localError.value =
        error instanceof Error ? error.message : __('Could not verify your passkey')
    }
  } finally {
    passkeyBusy.value = false
  }
}

async function signInAgain(name: string) {
  const user = session.user.value?.id
  if (!user || leaving.value) return
  localError.value = ''
  leaving.value = true
  try {
    const destination = pageToReturnTo()
    const config = await client.query(api.suite.security.loginConfig, { redirect_to: destination })
    const provider = config.social_providers.find((one) => one.name === name)
    if (!provider) throw new Error(__('This way to sign in is not available right now.'))
    leaveToSignInAgain(provider.auth_url, destination, user)
  } catch (error) {
    leaving.value = false
    localError.value = error instanceof Error ? error.message : __('Could not verify it’s you')
  }
}

async function verifyWithPassword() {
  if (!password.value || passwordBusy.value) return
  localError.value = ''
  passwordBusy.value = true
  try {
    await reauthMutation.run({
      method: 'password',
      password: password.value,
      ...(props.enrolled &&
        (factor.value === 'totp'
          ? { totp_code: totpCode.value }
          : { recovery_code: recoveryCode.value })),
    })
    open.value = false
    emit('verified')
  } catch (error) {
    localError.value = error instanceof Error ? error.message : __('Could not verify it’s you')
  } finally {
    passwordBusy.value = false
  }
}
</script>
