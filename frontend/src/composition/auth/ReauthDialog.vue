<template>
  <Dialog v-model:open="open" :title="__('Confirm it’s you')" size="sm" icon="lucide-shield-check">
    <div class="flex flex-col gap-5">
      <p class="text-p-base text-ink-gray-6">
        {{ __('Verify your identity before changing account security.') }}
      </p>

      <template v-if="hasPasskeys && passkeySupported">
        <Button
          class="w-full"
          variant="solid"
          size="md"
          icon-left="lucide-fingerprint"
          :label="__('Verify with passkey')"
          :loading="webauthnBusy"
          @click="verifyWithPasskey"
        />
        <div class="flex items-center gap-3 text-sm text-ink-gray-5" role="separator">
          <span class="h-px flex-1 bg-outline-gray-2" aria-hidden="true" />
          {{ __('or use your password') }}
          <span class="h-px flex-1 bg-outline-gray-2" aria-hidden="true" />
        </div>
      </template>

      <form :id="formId" class="flex flex-col gap-4" @submit.prevent="verifyWithPassword">
        <FormControl
          v-model="password"
          type="password"
          :label="__('Password')"
          autocomplete="current-password"
          variant="outline"
          autofocus
        />
        <FormControl
          v-if="enrolled && !useRecoveryCode"
          v-model="totpCode"
          type="text"
          inputmode="numeric"
          maxlength="6"
          :label="__('Authenticator code')"
          autocomplete="one-time-code"
          variant="outline"
          placeholder="000000"
        />
        <FormControl
          v-if="enrolled && useRecoveryCode"
          v-model="recoveryCode"
          type="text"
          :label="__('Recovery code')"
          autocomplete="off"
          variant="outline"
        />
        <Button
          v-if="enrolled"
          class="self-start"
          variant="ghost"
          size="sm"
          :label="
            useRecoveryCode
              ? __('Use an authenticator code instead')
              : __('Use a recovery code instead')
          "
          @click="useRecoveryCode = !useRecoveryCode"
        />
        <ErrorMessage :message="errorMessage" />
      </form>
    </div>
    <template #actions>
      <div class="flex justify-end gap-2">
        <Button :label="__('Cancel')" @click="open = false" />
        <Button
          type="submit"
          :form="formId"
          :label="__('Confirm')"
          variant="solid"
          :disabled="!password"
          :loading="reauthMutation.isPending"
          @click="verifyWithPassword"
        />
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog, ErrorMessage, FormControl } from 'frappe-ui'
import { computed, ref, useId, watch } from 'vue'

import { api, useMutation } from '@/api'
import { translate as __ } from '@/platform/translation'
import { getWebAuthnAssertion, isWebAuthnCancelled, isWebAuthnSupported } from '@/platform/webauthn'

const open = defineModel<boolean>('open', { required: true })
const props = defineProps<{
  enrolled: boolean
  hasPasskeys: boolean
  passkeyOriginSupported?: boolean
}>()
const emit = defineEmits<{ verified: [] }>()

const formId = `reauth-${useId()}`
const password = ref('')
const totpCode = ref('')
const recoveryCode = ref('')
const useRecoveryCode = ref(false)
const localError = ref('')
const webauthnBusy = ref(false)

const passkeySupported = computed(
  () => isWebAuthnSupported() && (props.passkeyOriginSupported ?? true),
)

const beginWebAuthn = useMutation(api.suite.security.beginReauthWebAuthn, { silent: true })
const reauthMutation = useMutation(api.suite.security.reauthVerify, { silent: true })

const errorMessage = computed(() => {
  if (localError.value) return localError.value
  const err: unknown = reauthMutation.error
  return err instanceof Error ? err.message : ''
})

watch(open, (isOpen) => {
  if (isOpen) {
    password.value = ''
    totpCode.value = ''
    recoveryCode.value = ''
    useRecoveryCode.value = false
    localError.value = ''
  }
})

async function verifyWithPasskey() {
  localError.value = ''
  webauthnBusy.value = true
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
    webauthnBusy.value = false
  }
}

async function verifyWithPassword() {
  if (!password.value || reauthMutation.isPending) return
  localError.value = ''
  try {
    await reauthMutation.run({
      method: 'password',
      password: password.value,
      totp_code: props.enrolled && !useRecoveryCode.value ? totpCode.value : undefined,
      recovery_code: props.enrolled && useRecoveryCode.value ? recoveryCode.value : undefined,
    })
  } catch {
    return
  }
  open.value = false
  emit('verified')
}
</script>
