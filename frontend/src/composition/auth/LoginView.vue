<template>
  <div class="flex h-full flex-col items-center overflow-auto bg-surface-base px-4">
    <div class="flex w-full max-w-xs flex-1 flex-col items-center justify-center py-16">
      <WorkspaceMark class="enter" size="lg" :name="workspaceTitle" :logo="workspaceLogo" />
      <div :key="stepKey" class="flex w-full flex-col items-center">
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
          <template v-if="step === 'primary'">
            <Alert
              v-if="browserSupportsWebAuthn && config.data && !config.data.passkey_supported"
              :title="__('Passkeys work on your trusted sign-in address')"
              :description="
                __('Open {0} to use a passkey, or sign in with your password here.', [
                  config.data.trusted_sign_in_url,
                ])
              "
              :primary-action="{
                label: __('Open trusted address'),
                onClick: openTrustedAddress,
              }"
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
              v-if="activeMfaMode === 'webauthn'"
              class="w-full"
              size="md"
              variant="solid"
              icon-left="lucide-fingerprint"
              :label="
                mfaMethods.includes('passkey')
                  ? __('Verify with passkey')
                  : __('Verify with security key')
              "
              :loading="passkeyBusy"
              autofocus
              @click="verifyWithWebAuthn"
            />
            <form
              v-else-if="activeMfaMode !== 'recovery'"
              class="flex flex-col gap-4"
              @submit.prevent="submitMfaCode(activeMfaMode)"
            >
              <FormControl
                v-model="code"
                type="text"
                inputmode="numeric"
                maxlength="6"
                autocomplete="one-time-code"
                :label="
                  activeMfaMode === 'totp' ? __('Authenticator code') : __('Verification code')
                "
                variant="outline"
                placeholder="000000"
                autofocus
              />
              <ErrorMessage :message="errorMessage" />
              <Button
                class="mt-2 w-full"
                size="md"
                type="submit"
                variant="solid"
                :label="__('Verify')"
                :disabled="code.trim().length < 6"
                :loading="verifyCode.isPending"
              />
            </form>
            <form v-else class="flex flex-col gap-4" @submit.prevent="submitMfaCode('recovery')">
              <FormControl
                v-model="code"
                type="text"
                autocomplete="off"
                :label="__('Recovery code')"
                variant="outline"
                autofocus
              />
              <ErrorMessage :message="errorMessage" />
              <Button
                class="mt-2 w-full"
                size="md"
                type="submit"
                variant="solid"
                :label="__('Verify')"
                :disabled="code.trim().length < 8"
                :loading="verifyCode.isPending"
              />
            </form>
            <ErrorMessage v-if="activeMfaMode === 'webauthn'" :message="errorMessage" />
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

          <form
            v-else-if="step === 'recovery'"
            class="flex flex-col gap-4"
            @submit.prevent="submitAdminRecovery"
          >
            <FormControl
              v-model="email"
              type="text"
              autocomplete="username"
              :label="loginLabel"
              variant="outline"
              autofocus
            />
            <FormControl
              v-model="password"
              type="password"
              autocomplete="current-password"
              :label="__('Password')"
              variant="outline"
            />
            <FormControl
              v-if="!recoveryFromLink"
              v-model="recoveryToken"
              type="text"
              autocomplete="off"
              :label="__('Recovery authorization')"
              variant="outline"
            />
            <ErrorMessage :message="errorMessage" />
            <Button
              class="mt-2 w-full"
              size="md"
              type="submit"
              variant="solid"
              :label="__('Continue')"
              :disabled="!email || !password || !recoveryToken"
              :loading="adminRecoveryMutation.isPending"
            />
          </form>
        </div>

        <nav
          v-if="step !== 'signed-in' && (step !== 'primary' || passwordEnabled || emailLinkEnabled)"
          class="enter mt-6 flex flex-wrap items-center justify-center gap-x-1"
          style="--delay: 0.22s"
          :aria-label="step === 'mfa' ? __('Other ways to verify') : __('Other sign-in options')"
        >
          <template v-if="step === 'primary'">
            <Button
              v-if="emailLinkEnabled"
              class="text-ink-gray-5"
              variant="ghost"
              size="sm"
              :label="__('Email me a sign-in link')"
              @click="openEmailLink"
            />
            <Button
              v-if="passwordEnabled"
              class="text-ink-gray-5"
              variant="ghost"
              size="sm"
              :label="__('Forgot password?')"
              route="/mail/reset-password"
            />
          </template>
          <template v-else>
            <template v-if="step === 'mfa'">
              <Button
                v-for="mode in otherMfaModes"
                :key="mode.value"
                class="text-ink-gray-5"
                variant="ghost"
                size="sm"
                :label="mode.label"
                @click="switchMfaMode(mode.value)"
              />
            </template>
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
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'

import { api, useMutation, useQuery } from '@/api'
import { signInDestination } from '@/composition/auth/destination'
import WorkspaceMark from '@/composition/onboarding/WorkspaceMark.vue'
import { translate as __ } from '@/platform/translation'
import { getWebAuthnAssertion, isWebAuthnCancelled, isWebAuthnSupported } from '@/platform/webauthn'
import SuiteMark from '@/shell/SuiteMark.vue'

const route = useRoute()

const passwordLogin = useMutation(api.suite.security.loginPassword, { silent: true })
const emailLink = useMutation(api.suite.security.sendLoginLink, { silent: true })
const verifyCode = useMutation(api.suite.security.verifyMfaCode, { silent: true })
const beginWebAuthn = useMutation(api.suite.security.beginWebAuthnLogin, { silent: true })
const finishWebAuthn = useMutation(api.suite.security.finishWebAuthnLogin, { silent: true })
const adminRecoveryMutation = useMutation(api.suite.security.startAdminRecovery, { silent: true })

function takeInitialRecoveryToken(): string {
  if (typeof window !== 'undefined') {
    const hash = window.location.hash
    if (hash.startsWith('#recovery=')) {
      const token = decodeURIComponent(hash.slice('#recovery='.length)).trim()
      if (token) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search)
        return token
      }
    }
  }
  return ''
}

const SOCIAL_DESTINATION = 'suite-login-destination'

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

const initialRecoveryToken = takeInitialRecoveryToken()
const socialVerification = ref(takeSocialVerification())
const config = useQuery(api.suite.security.loginConfig, () => ({
  redirect_to: safeRedirectTarget(),
}))
type Step =
  | 'primary'
  | 'mfa'
  | 'recovery'
  | 'signed-in'
  | 'password-expired'
  | 'email-link'
  | 'email-link-sent'
const step = ref<Step>(
  initialRecoveryToken ? 'recovery' : socialVerification.value ? 'mfa' : 'primary',
)
const email = ref('')
const password = ref('')
const code = ref('')
const recoveryToken = ref(initialRecoveryToken)
const recoveryFromLink = ref(Boolean(initialRecoveryToken))
const challengeId = ref(socialVerification.value?.challenge ?? '')
const mfaMethods = ref<string[]>(socialVerification.value?.methods ?? [])
type MfaMode = 'webauthn' | 'totp' | 'recovery' | 'sent_code'
const chosenMfaMode = ref<MfaMode | null>(null)
const errorMessage = ref('')
const signedInNotice = ref('')
const destinationAfterNotice = ref<string | null>(null)
const passkeyBusy = ref(false)

const browserSupportsWebAuthn = isWebAuthnSupported()
const canUsePasskey = computed(
  () => browserSupportsWebAuthn && config.data?.passkey_supported !== false,
)
const hasWebAuthnMfa = computed(
  () => mfaMethods.value.includes('passkey') || mfaMethods.value.includes('security_key'),
)
const passwordEnabled = computed(() => config.data?.password_login_enabled !== false)
const loginLabel = computed(() => config.data?.login_label ?? __('Email'))
const emailLinkEnabled = computed(() => config.data?.email_link_enabled === true)
const socialProviders = computed(() => config.data?.social_providers ?? [])
const workspaceTitle = computed(() => config.data?.workspace_name || __('Frappe Suite'))
const workspaceLogo = computed(() => config.data?.workspace_logo || null)

const availableMfaModes = computed(() => {
  const modes: { value: MfaMode; label: string }[] = []
  if (hasWebAuthnMfa.value && canUsePasskey.value) {
    modes.push({
      value: 'webauthn',
      label: mfaMethods.value.includes('passkey') ? __('Use a passkey') : __('Use a security key'),
    })
  }
  if (mfaMethods.value.includes('totp')) {
    modes.push({
      value: 'totp',
      label: __('Use authenticator app'),
    })
  }
  if (mfaMethods.value.includes('sent_code')) {
    modes.push({ value: 'sent_code', label: __('Use the code we sent you') })
  }
  if (mfaMethods.value.includes('recovery_code')) {
    modes.push({
      value: 'recovery',
      label: __('Use a recovery code'),
    })
  }
  return modes
})
const activeMfaMode = computed<MfaMode>(
  () => chosenMfaMode.value ?? availableMfaModes.value[0]?.value ?? 'recovery',
)
const otherMfaModes = computed(() =>
  availableMfaModes.value.filter((mode) => mode.value !== activeMfaMode.value),
)

const stepKey = computed(() => (step.value === 'mfa' ? `mfa-${activeMfaMode.value}` : step.value))
const copy = computed(() => {
  if (step.value === 'mfa') {
    const subtitle =
      activeMfaMode.value === 'webauthn'
        ? __('Use your passkey or security key to finish signing in.')
        : activeMfaMode.value === 'totp'
          ? __('Enter the six-digit code from your authenticator app.')
          : activeMfaMode.value === 'sent_code'
            ? __('Enter the six-digit code we sent you by email or text message.')
            : __('Enter one of the recovery codes you saved.')
    return { title: __('Verify it’s you'), subtitle }
  }
  if (step.value === 'recovery') {
    return {
      title: __('Recover your account'),
      subtitle: __('Use your password and the one-time recovery authorization from your Admin.'),
    }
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
      chosenMfaMode.value = null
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

async function submitMfaCode(method: Exclude<MfaMode, 'webauthn'>) {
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

async function submitAdminRecovery() {
  errorMessage.value = ''
  try {
    const result = await adminRecoveryMutation.run({
      usr: email.value.trim(),
      pwd: password.value,
      recovery_token: recoveryToken.value.trim(),
    })
    finishSignIn(result.redirect_to)
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : __('Invalid or expired recovery authorization')
  }
}

function switchMfaMode(mode: MfaMode) {
  chosenMfaMode.value = mode
  code.value = ''
  errorMessage.value = ''
}

function resetToPrimary() {
  step.value = 'primary'
  socialVerification.value = null
  challengeId.value = ''
  mfaMethods.value = []
  code.value = ''
  recoveryToken.value = ''
  recoveryFromLink.value = false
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
