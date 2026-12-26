<template>
  <Dialog v-model:open="open" :title="__('Confirm it’s you')" size="sm" icon="lucide-key-round">
    <div class="flex flex-col gap-5">
      <p v-if="intro" class="text-p-base text-ink-gray-6">{{ intro }}</p>

      <ul
        v-if="choosing"
        class="divide-y divide-outline-gray-1 overflow-hidden rounded-lg border border-outline-gray-2"
      >
        <li v-for="other in otherWays" :key="other.key">
          <button
            type="button"
            class="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-surface-gray-2 focus-visible:bg-surface-gray-2 focus-visible:outline-none disabled:opacity-50"
            :disabled="leaving"
            @click="other.choose"
          >
            <span class="size-4 shrink-0 text-ink-gray-6" :class="other.icon" aria-hidden="true" />
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="text-base text-ink-gray-8">{{ other.label }}</span>
              <span class="text-p-sm text-ink-gray-5">{{ other.hint }}</span>
            </span>
            <span class="lucide-chevron-right size-4 shrink-0 text-ink-gray-4" aria-hidden="true" />
          </button>
        </li>
      </ul>

      <Button
        v-else-if="way === 'passkey'"
        class="w-full"
        variant="solid"
        size="md"
        icon-left="lucide-fingerprint"
        :label="__('Continue with passkey')"
        :loading="passkeyBusy"
        @click="verifyWithPasskey"
      />

      <div v-else-if="way === 'provider'" class="flex flex-col gap-2">
        <Button
          v-for="provider in providers"
          :key="provider.name"
          class="w-full"
          size="md"
          variant="solid"
          :label="__('Sign in again with {0}', [provider.provider_name])"
          :loading="leaving"
          @click="signInAgain(provider.name)"
        />
        <p class="text-center text-p-sm text-ink-gray-5">
          {{ __('You’ll come back here to finish.') }}
        </p>
      </div>

      <form
        v-else-if="way === 'password'"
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
          autofocus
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
          class="-ml-2 self-start"
          variant="ghost"
          size="sm"
          :label="factor === 'totp' ? __('Use a recovery code') : __('Use an authenticator code')"
          @click="useRecoveryCode = !useRecoveryCode"
        />
      </form>

      <p v-else-if="status.data" class="text-p-base text-ink-gray-6">
        {{
          __(
            'Sign out and sign in again, then make this change within five minutes. If you’re still asked to confirm, contact your admin.',
          )
        }}
      </p>
      <ErrorMessage :message="localError || status.error?.message" />

      <Button
        v-if="choosing || otherWays.length"
        class="self-center"
        variant="ghost"
        :label="choosing ? __('Back') : __('Try another way')"
        :disabled="leaving"
        @click="toggleChoosing"
      />
    </div>
    <template v-if="!choosing && way === 'password'" #actions>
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
import { useEventListener } from '@vueuse/core'
import { Button, Dialog, ErrorMessage, FormControl } from 'frappe-ui'
import { computed, ref, useId, watch } from 'vue'

import { api, client, useMutation, useQuery } from '@/api'
import { useSession } from '@/platform/session'
import {
  forgetSignInAgain,
  leaveToSignInAgain,
  pageToReturnTo,
} from '@/platform/settings/signInAgain'
import { translate as __ } from '@/platform/translation'
import { getWebAuthnAssertion, isWebAuthnCancelled, isWebAuthnSupported } from '@/platform/webauthn'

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

type Way = 'passkey' | 'provider' | 'password'
const ways = computed<Way[]>(() => [
  ...(canUsePasskey.value ? (['passkey'] as const) : []),
  ...(providers.value.length ? (['provider'] as const) : []),
  ...(hasPassword.value ? (['password'] as const) : []),
])
const chosen = ref<Way>()
const way = computed(() =>
  chosen.value && ways.value.includes(chosen.value) ? chosen.value : ways.value[0],
)
const choosing = ref(false)
function switchTo(next: Way) {
  localError.value = ''
  chosen.value = next
  choosing.value = false
}
function toggleChoosing() {
  localError.value = ''
  choosing.value = !choosing.value
}

const intro = computed(() => {
  if (choosing.value) return __('Choose another way to confirm.')
  if (way.value === 'passkey') return __('Use a passkey you already have.')
  if (way.value === 'provider') return __('Verify your identity before changing account security.')
  return ''
})

interface OtherWay {
  key: string
  label: string
  hint: string
  icon: string
  choose: () => void
}
const otherWays = computed<OtherWay[]>(() =>
  ways.value
    .filter((one) => one !== way.value)
    .flatMap((one): OtherWay[] => {
      if (one === 'passkey') {
        return [
          {
            key: one,
            label: __('Passkey'),
            hint: __('Fingerprint, face or device PIN'),
            icon: 'lucide-fingerprint',
            choose: () => switchTo(one),
          },
        ]
      }
      if (one === 'password') {
        return [
          {
            key: one,
            label: props.enrolled ? __('Password and code') : __('Password'),
            hint: passwordHint.value,
            icon: 'lucide-key-round',
            choose: () => switchTo(one),
          },
        ]
      }
      return providers.value.map((provider) => ({
        key: provider.name,
        label: __('Sign in again with {0}', [provider.provider_name]),
        hint: __('You’ll come back here to finish.'),
        icon: 'lucide-log-in',
        choose: () => void signInAgain(provider.name),
      }))
    }),
)
const passwordHint = computed(() => {
  if (!props.enrolled) return __('The password you sign in with')
  return props.hasAuthenticator
    ? __('Code from your authenticator app, or a recovery code')
    : __('With one of your recovery codes')
})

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
    chosen.value = undefined
    choosing.value = false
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
