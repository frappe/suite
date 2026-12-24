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
          :loading="passkeyBusy"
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
          v-if="enrolled && factor === 'totp'"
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
          v-if="enrolled && factor === 'recovery'"
          v-model="recoveryCode"
          type="text"
          :label="__('Recovery code')"
          autocomplete="off"
          variant="outline"
        />
        <p v-if="enrolled && factor === 'security_key'" class="text-p-sm text-ink-gray-6">
          {{ __('You’ll touch your security key after you confirm.') }}
        </p>
        <div v-if="enrolled" class="flex flex-wrap gap-1">
          <Button
            v-for="option in otherFactors"
            :key="option.value"
            variant="ghost"
            size="sm"
            :label="option.label"
            @click="factor = option.value"
          />
        </div>
        <ErrorMessage :message="localError" />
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
          :loading="passwordBusy"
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
  credentials: readonly { user_verified: boolean }[]
  passkeyOriginSupported?: boolean
}>()
const emit = defineEmits<{ verified: [] }>()

const formId = `reauth-${useId()}`
const password = ref('')
const totpCode = ref('')
const recoveryCode = ref('')
const localError = ref('')
const passkeyBusy = ref(false)
const passwordBusy = ref(false)

const passkeySupported = computed(() => isWebAuthnSupported() && props.passkeyOriginSupported)

const hasPasskeys = computed(() => props.credentials.some((key) => key.user_verified))
const hasTouchOnlyKeys = computed(
  () => passkeySupported.value && props.credentials.some((key) => !key.user_verified),
)

type Factor = 'totp' | 'recovery' | 'security_key'
const factor = ref<Factor>('totp')
const otherFactors = computed(() => {
  const options: { value: Factor; label: string }[] = [
    { value: 'totp', label: __('Use an authenticator code instead') },
    { value: 'recovery', label: __('Use a recovery code instead') },
  ]
  if (hasTouchOnlyKeys.value) {
    options.unshift({ value: 'security_key', label: __('Use a security key instead') })
  }
  return options.filter((option) => option.value !== factor.value)
})

const beginWebAuthn = useMutation(api.suite.security.beginReauthWebAuthn, { silent: true })
const reauthMutation = useMutation(api.suite.security.reauthVerify, { silent: true })

watch(open, (isOpen) => {
  if (isOpen) {
    password.value = ''
    totpCode.value = ''
    recoveryCode.value = ''
    factor.value = hasTouchOnlyKeys.value ? 'security_key' : 'totp'
    localError.value = ''
  }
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

async function verifyWithPassword() {
  if (!password.value || passwordBusy.value) return
  localError.value = ''
  passwordBusy.value = true
  try {
    const factorProof = props.enrolled ? await secondFactor() : undefined
    await reauthMutation.run({ method: 'password', password: password.value, ...factorProof })
    open.value = false
    emit('verified')
  } catch (error) {
    if (!isWebAuthnCancelled(error)) {
      localError.value = error instanceof Error ? error.message : __('Could not verify it’s you')
    }
  } finally {
    passwordBusy.value = false
  }
}

async function secondFactor() {
  if (factor.value === 'totp') return { totp_code: totpCode.value }
  if (factor.value === 'recovery') return { recovery_code: recoveryCode.value }
  const start = await beginWebAuthn.run({ after_password: true })
  return {
    challenge_id: start.challenge_id,
    credential: await getWebAuthnAssertion(start.options),
  }
}
</script>
