<template>
  <div class="flex h-full flex-col items-center overflow-auto bg-surface-base px-4">
    <div class="flex w-full max-w-xs flex-1 flex-col items-center justify-center py-16">
      <WorkspaceMark class="enter" size="lg" :name="workspaceTitle" :logo="workspaceLogo" />
      <div :key="step" class="flex w-full flex-col items-center">
        <h1 class="enter mt-8 text-center text-3xl-semibold text-ink-gray-9" style="--delay: 0.06s">
          {{ copy.title }}
        </h1>
        <p
          v-if="copy.subtitle"
          class="enter mt-2 text-center text-p-base text-ink-gray-6"
          style="--delay: 0.1s"
        >
          {{ copy.subtitle }}
        </p>

        <div class="enter mt-8 flex w-full flex-col gap-4" style="--delay: 0.16s">
          <Alert
            v-if="
              (step === 'primary' || (step === 'mfa' && mfaMethods.includes('passkey'))) &&
              browserSupportsWebAuthn &&
              config.data &&
              !config.data.passkey_supported
            "
            :title="__('Passkeys work on your trusted sign-in address')"
            :description="
              __('Open {0} to sign in with a passkey.', [config.data.trusted_sign_in_url])
            "
            :primary-action="{
              label: __('Open trusted address'),
              onClick: openTrustedAddress,
            }"
          />
          <template v-if="step === 'primary'">
            <SignedInAccounts
              v-if="config.data?.allow_multiple_accounts"
              :destination="safeRedirectTarget()"
            />
            <Button
              v-if="canUsePasskey"
              class="w-full"
              size="md"
              variant="solid"
              icon-left="lucide-fingerprint"
              :label="__('Sign in with a passkey')"
              :loading="passkeyBusy"
              @click="signInWithPasskey"
            />
            <p
              v-if="canUsePasskey && passwordEnabled"
              class="text-center text-sm text-ink-gray-5"
              role="separator"
            >
              {{ __('or') }}
            </p>

            <form
              v-if="passwordEnabled"
              class="flex flex-col gap-4"
              @submit.prevent="submitPassword"
            >
              <FormControl
                v-model="email"
                type="text"
                name="username"
                autocomplete="username webauthn"
                :label="loginLabel"
                variant="outline"
                :autofocus="!canUsePasskey"
              />
              <FormControl
                v-model="password"
                type="password"
                name="password"
                autocomplete="current-password"
                :label="__('Password')"
                variant="outline"
              />
              <RouterLink
                to="/mail/reset-password"
                class="-mt-2 self-end rounded-2 text-sm text-ink-gray-5 hover:text-ink-gray-8 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-3"
              >
                {{ __('Forgot password?') }}
              </RouterLink>
              <ErrorMessage :message="errorMessage" />
              <Button
                class="mt-2 w-full"
                size="md"
                type="submit"
                :variant="canUsePasskey ? 'subtle' : 'solid'"
                :label="__('Sign in')"
                :disabled="!email || !password"
                :loading="passwordLogin.isPending"
              />
            </form>
            <ErrorMessage v-else :message="errorMessage" />

            <p
              v-if="socialProviders.length && (canUsePasskey || passwordEnabled)"
              class="text-center text-sm text-ink-gray-5"
              role="separator"
            >
              {{ __('or') }}
            </p>
            <div v-if="socialProviders.length" class="flex flex-col gap-2">
              <Button
                v-for="provider in socialProviders"
                :key="provider.name"
                class="w-full"
                size="md"
                variant="outline"
                :label="__('Continue with {0}', [provider.provider_name])"
                @click="openSocialLogin(provider.auth_url)"
              >
                <template v-if="provider.icon" #prefix>
                  <img
                    :src="provider.icon"
                    :alt="provider.provider_name"
                    class="size-4 shrink-0 object-contain"
                  />
                </template>
              </Button>
            </div>
          </template>

          <template v-else-if="step === 'mfa'">
            <Button
              v-if="canVerifyWithPasskey"
              class="w-full"
              size="md"
              variant="solid"
              icon-left="lucide-fingerprint"
              :label="__('Verify with passkey')"
              :loading="passkeyBusy"
              autofocus
              @click="verifyWithWebAuthn"
            />
            <p
              v-if="canVerifyWithPasskey && codeMethod"
              class="text-center text-sm text-ink-gray-5"
              role="separator"
            >
              {{ __('or') }}
            </p>
            <form
              v-if="codeMethod"
              ref="codeForm"
              class="flex flex-col gap-4"
              @submit.prevent="submitMfaCode(codeMethod)"
            >
              <FormControl
                v-if="codeMethod === 'totp'"
                v-model="code"
                type="text"
                inputmode="numeric"
                autocomplete="one-time-code"
                :label="__('Authenticator code')"
                variant="outline"
                placeholder="000000"
                :autofocus="!canVerifyWithPasskey"
              />
              <FormControl
                v-else
                v-model="code"
                type="text"
                autocomplete="off"
                :label="__('Recovery code')"
                variant="outline"
                autofocus
              />
              <button
                v-if="otherCodeMethod"
                type="button"
                class="-mt-2 self-end rounded-2 text-sm text-ink-gray-5 hover:text-ink-gray-8 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-3"
                @click="switchCodeMethod(otherCodeMethod)"
              >
                {{
                  otherCodeMethod === 'recovery'
                    ? __('Use a recovery code')
                    : __('Use authenticator app')
                }}
              </button>
              <ErrorMessage :message="errorMessage" />
              <Button
                class="mt-2 w-full"
                size="md"
                type="submit"
                :variant="canVerifyWithPasskey ? 'subtle' : 'solid'"
                :label="__('Verify')"
                :disabled="code.trim().length < (codeMethod === 'totp' ? 6 : 8)"
                :loading="verifyCode.isPending"
              />
            </form>
            <ErrorMessage v-else :message="errorMessage" />
          </template>

          <Button
            v-else-if="step === 'signed-in'"
            class="w-full"
            size="md"
            variant="solid"
            :label="__('Continue')"
            autofocus
            @click="finishSignIn(destinationAfterNotice)"
          />

          <form
            v-else-if="step === 'email-link'"
            class="flex flex-col gap-4"
            @submit.prevent="submitEmailLink"
          >
            <FormControl
              v-model="email"
              type="email"
              autocomplete="email"
              :label="__('Email')"
              variant="outline"
              autofocus
            />
            <ErrorMessage :message="errorMessage" />
            <Button
              class="mt-2 w-full"
              size="md"
              type="submit"
              variant="solid"
              :label="__('Email me a link')"
              :disabled="!email"
              :loading="emailLink.isPending"
            />
          </form>
        </div>

        <nav
          v-if="step !== 'signed-in' && (step !== 'primary' || emailLinkEnabled)"
          class="enter mt-6 flex flex-wrap items-center justify-center gap-x-1"
          style="--delay: 0.22s"
          :aria-label="__('Other sign-in options')"
        >
          <Button
            v-if="step === 'primary'"
            class="text-ink-gray-5"
            variant="ghost"
            size="sm"
            :label="__('Email me a sign-in link')"
            @click="openEmailLink"
          />
          <template v-else>
            <Button
              v-if="step === 'mfa' && !codeMethod && mfaMethods.includes('recovery_code')"
              class="text-ink-gray-5"
              variant="ghost"
              size="sm"
              :label="__('Use a recovery code')"
              @click="switchCodeMethod('recovery')"
            />
            <Button
              class="text-ink-gray-5"
              variant="ghost"
              size="sm"
              :label="__('Back to sign in')"
              @click="resetToPrimary"
            />
          </template>
        </nav>
      </div>
    </div>
    <footer class="flex items-center gap-2 pb-6 text-sm text-ink-gray-5">
      <SuiteMark :size="18" />
      {{ __('Frappe Suite') }}
    </footer>
  </div>
</template>

<script setup lang="ts">
import { Alert, Button, ErrorMessage, FormControl } from 'frappe-ui'
import { computed, nextTick, ref, useTemplateRef } from 'vue'
import { RouterLink, useRoute } from 'vue-router'

import { api, useMutation, useQuery } from '@/api'
import { signInDestination } from '@/composition/auth/destination'
import SignedInAccounts from '@/composition/auth/SignedInAccounts.vue'
import WorkspaceMark from '@/composition/onboarding/WorkspaceMark.vue'
import { SOCIAL_DESTINATION } from '@/platform/settings/signInAgain'
import { translate as __ } from '@/platform/translation'
import { getWebAuthnAssertion, isWebAuthnCancelled, isWebAuthnSupported } from '@/platform/webauthn'
import SuiteMark from '@/shell/SuiteMark.vue'

const route = useRoute()

const passwordLogin = useMutation(api.suite.security.loginPassword, { silent: true })
const emailLink = useMutation(api.suite.security.sendLoginLink, { silent: true })
const verifyCode = useMutation(api.suite.security.verifyMfaCode, { silent: true })
const beginWebAuthn = useMutation(api.suite.security.beginWebAuthnLogin, { silent: true })
const finishWebAuthn = useMutation(api.suite.security.finishWebAuthnLogin, { silent: true })

function takeSocialVerification() {
  const params = new URLSearchParams(window.location.hash.slice(1))
  const challenge = params.get('verify')
  if (!challenge) return null
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
  const destination =
    params.get('from') === 'social_login' ? sessionStorage.getItem(SOCIAL_DESTINATION) : null
  sessionStorage.removeItem(SOCIAL_DESTINATION)
  return { challenge, methods: (params.get('methods') ?? '').split(','), destination }
}

const socialVerification = ref(takeSocialVerification())
const config = useQuery(api.suite.security.loginConfig, () => ({
  redirect_to: safeRedirectTarget(),
}))
type Step = 'primary' | 'mfa' | 'signed-in' | 'password-expired' | 'email-link' | 'email-link-sent'
const step = ref<Step>(socialVerification.value ? 'mfa' : 'primary')
const email = ref('')
const password = ref('')
const code = ref('')
const challengeId = ref(socialVerification.value?.challenge ?? '')
const mfaMethods = ref<string[]>(socialVerification.value?.methods ?? [])
type CodeMethod = 'totp' | 'recovery'
const chosenCodeMethod = ref<CodeMethod | null>(null)
const codeForm = useTemplateRef<HTMLFormElement>('codeForm')
const errorMessage = ref('')
const signedInNotice = ref('')
const destinationAfterNotice = ref<string | null>(null)
const passkeyBusy = ref(false)

const browserSupportsWebAuthn = isWebAuthnSupported()
const canUsePasskey = computed(
  () => browserSupportsWebAuthn && config.data?.passkey_supported !== false,
)
const passwordEnabled = computed(() => config.data?.password_login_enabled !== false)
const loginLabel = computed(() => config.data?.login_label ?? __('Email'))
const emailLinkEnabled = computed(() => config.data?.email_link_enabled === true)
const socialProviders = computed(() => config.data?.social_providers ?? [])
const workspaceTitle = computed(() => config.data?.workspace_name || __('Frappe Suite'))
const workspaceLogo = computed(() => config.data?.workspace_logo || null)

const canVerifyWithPasskey = computed(
  () => mfaMethods.value.includes('passkey') && canUsePasskey.value,
)
const codeMethod = computed<CodeMethod | null>(() => {
  if (chosenCodeMethod.value) return chosenCodeMethod.value
  if (mfaMethods.value.includes('totp')) return 'totp'
  if (canVerifyWithPasskey.value) return null
  return mfaMethods.value.includes('recovery_code') ? 'recovery' : null
})
const otherCodeMethod = computed<CodeMethod | null>(() => {
  if (codeMethod.value === 'totp')
    return mfaMethods.value.includes('recovery_code') ? 'recovery' : null
  return mfaMethods.value.includes('totp') ? 'totp' : null
})

const copy = computed(() => {
  if (step.value === 'mfa') {
    let subtitle = canVerifyWithPasskey.value
      ? __('Use your passkey to finish signing in.')
      : __(
          'This browser can’t use your passkey. Sign in on a device that can, or ask your admin to reset two-factor authentication.',
        )
    if (codeMethod.value === 'totp')
      subtitle = canVerifyWithPasskey.value
        ? __('Use your passkey or a code from your authenticator app.')
        : __('Enter the six-digit code from your authenticator app.')
    else if (codeMethod.value === 'recovery')
      subtitle = __('Enter one of the recovery codes you saved.')
    return { title: __('Verify it’s you'), subtitle }
  }
  if (step.value === 'signed-in') {
    return { title: __('You’re signed in'), subtitle: signedInNotice.value }
  }
  if (step.value === 'email-link') {
    return {
      title: __('Sign in by email'),
      subtitle: __('We’ll email you a link that signs you in.'),
    }
  }
  if (step.value === 'email-link-sent') {
    return {
      title: __('Check your email'),
      subtitle: __('If {0} has an account here, a sign-in link is on its way.', [email.value]),
    }
  }
  if (step.value === 'password-expired') {
    return {
      title: __('Your password has expired'),
      subtitle: __('We emailed you a link to choose a new one. Then sign in again.'),
    }
  }
  return {
    title: __('Sign in to {0}', [workspaceTitle.value]),
    subtitle: '',
  }
})

function openTrustedAddress() {
  const url = config.data?.trusted_sign_in_url
  if (url) window.location.assign(url)
}

function openSocialLogin(authUrl: string) {
  sessionStorage.setItem(SOCIAL_DESTINATION, safeRedirectTarget())
  window.location.assign(authUrl)
}

function safeRedirectTarget(): string {
  return signInDestination(socialVerification.value?.destination ?? route.query['redirect-to'])
}

function finishSignIn(destination: string | null | undefined) {
  window.location.assign(signInDestination(socialVerification.value?.destination ?? destination))
}

function showSignedInNotice(notice: string, destination: string | null) {
  signedInNotice.value = notice
  destinationAfterNotice.value = destination
  step.value = 'signed-in'
}

async function signInWithPasskey() {
  errorMessage.value = ''
  passkeyBusy.value = true
  try {
    const start = await beginWebAuthn.run({})
    const assertion = await getWebAuthnAssertion(start.options)
    const result = await finishWebAuthn.run({
      challenge_id: start.challenge_id,
      credential: assertion,
      mfa: false,
      redirect_to: safeRedirectTarget(),
    })
    finishSignIn(result.redirect_to)
  } catch (error) {
    if (!isWebAuthnCancelled(error)) {
      errorMessage.value =
        error instanceof Error ? error.message : __('Could not sign in with passkey')
    }
  } finally {
    passkeyBusy.value = false
  }
}

async function submitPassword() {
  if (!email.value || !password.value) return
  errorMessage.value = ''
  try {
    const result = await passwordLogin.run({
      usr: email.value.trim(),
      pwd: password.value,
      redirect_to: safeRedirectTarget(),
    })
    if (result.status === 'mfa_required') {
      challengeId.value = result.challenge_id ?? ''
      mfaMethods.value = [...result.methods]
      chosenCodeMethod.value = null
      code.value = ''
      step.value = 'mfa'
      return
    }
    if (result.status === 'password_expired') {
      password.value = ''
      step.value = 'password-expired'
      return
    }
    if (result.grace_deadline && !result.enrollment_required) {
      showSignedInNotice(
        __(
          'Your organization requires two-factor authentication by {0}. Set it up in Settings → Security.',
          [new Date(result.grace_deadline).toLocaleDateString(undefined, { dateStyle: 'medium' })],
        ),
        result.redirect_to,
      )
      return
    }
    finishSignIn(result.redirect_to)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : __('Incorrect email or password')
  }
}

function openEmailLink() {
  errorMessage.value = ''
  step.value = 'email-link'
}

async function submitEmailLink() {
  errorMessage.value = ''
  try {
    await emailLink.run({ email: email.value.trim(), redirect_to: safeRedirectTarget() })
    step.value = 'email-link-sent'
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : __('Could not send the link')
  }
}

async function verifyWithWebAuthn() {
  errorMessage.value = ''
  passkeyBusy.value = true
  try {
    const start = await beginWebAuthn.run({ challenge_id: challengeId.value })
    const assertion = await getWebAuthnAssertion(start.options)
    const result = await finishWebAuthn.run({
      challenge_id: start.challenge_id,
      credential: assertion,
      mfa: true,
    })
    finishSignIn(result.redirect_to)
  } catch (error) {
    if (!isWebAuthnCancelled(error)) {
      errorMessage.value =
        error instanceof Error ? error.message : __('Could not verify your passkey')
    }
  } finally {
    passkeyBusy.value = false
  }
}

async function submitMfaCode(method: CodeMethod) {
  errorMessage.value = ''
  try {
    const result = await verifyCode.run({
      challenge_id: challengeId.value,
      code: code.value.trim(),
      method,
    })
    if (method === 'recovery') {
      showSignedInNotice(
        __(
          'Recovery codes left: {0}. If you lost a sign-in method, replace it in Settings → Security.',
          [result.recovery_codes_remaining ?? 0],
        ),
        result.redirect_to,
      )
      return
    }
    finishSignIn(result.redirect_to)
  } catch (error) {
    errorMessage.value =
      error instanceof Error
        ? error.message
        : method === 'recovery'
          ? __('Invalid recovery code')
          : __('Invalid verification code')
  }
}

async function switchCodeMethod(method: CodeMethod) {
  chosenCodeMethod.value = method
  code.value = ''
  errorMessage.value = ''
  await nextTick()
  codeForm.value?.querySelector('input')?.focus()
}

function resetToPrimary() {
  step.value = 'primary'
  socialVerification.value = null
  challengeId.value = ''
  mfaMethods.value = []
  chosenCodeMethod.value = null
  code.value = ''
  errorMessage.value = ''
}
</script>

<style scoped>
.enter {
  animation: enter 0.7s cubic-bezier(0.16, 1, 0.3, 1) var(--delay, 0s) both;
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
