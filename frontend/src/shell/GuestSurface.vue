<template>
  <div
    class="flex h-full min-h-0 flex-col bg-surface-base text-ink-gray-8"
    data-testid="guest-frame"
  >
    <header
      class="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-outline-gray-1 px-3 sm:px-5"
    >
      <div class="flex min-w-0 items-center gap-2">
        <img :src="suiteLogo" alt="" class="size-6 shrink-0" />
        <span class="truncate text-base-semibold text-ink-gray-9">{{ __('Frappe Suite') }}</span>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <div v-if="$slots.uploads" class="grid size-7 place-items-center">
          <slot name="uploads" />
        </div>
        <Button v-if="refusal !== 'sign-in'" :label="__('Sign in')" @click="signIn" />
      </div>
    </header>

    <DesktopShell :scroll="scroll === 'shell'" class="min-h-0 flex-1">
      <section
        v-if="refusal === 'link'"
        class="flex min-h-full items-center justify-center px-5 py-16"
        aria-labelledby="guest-link-title"
      >
        <div class="w-full max-w-md text-center">
          <div
            class="mx-auto grid size-12 place-items-center rounded-full bg-surface-gray-2 text-ink-gray-5"
          >
            <span class="lucide-link-2-off size-6" aria-hidden="true" />
          </div>
          <h1 id="guest-link-title" class="mt-4 text-2xl-semibold text-ink-gray-9">
            {{ __('Link unavailable') }}
          </h1>
          <p class="mt-2 text-p-base text-ink-gray-6">
            {{ __('This link no longer works. Ask the person who shared it for a new one.') }}
          </p>
        </div>
      </section>
      <section
        v-else-if="refusal === 'sign-in'"
        class="flex min-h-full items-center justify-center px-5 py-16"
        aria-labelledby="guest-sign-in-title"
      >
        <div class="w-full max-w-md text-center">
          <div
            class="mx-auto grid size-12 place-items-center rounded-full bg-surface-gray-2 text-ink-gray-5"
          >
            <span class="lucide-log-in size-6" aria-hidden="true" />
          </div>
          <h1 id="guest-sign-in-title" class="mt-4 text-2xl-semibold text-ink-gray-9">
            {{ __('Sign in to open this') }}
          </h1>
          <p class="mt-2 text-p-base text-ink-gray-6">
            {{ __('If someone sent you a share link, open that link.') }}
          </p>
          <Button
            class="mt-6"
            variant="solid"
            theme="gray"
            :label="__('Sign in')"
            @click="signIn"
          />
        </div>
      </section>
      <slot v-else />
    </DesktopShell>
  </div>
</template>

<script setup lang="ts">
import { Button, DesktopShell } from 'frappe-ui'
import { computed, provide, ref, useSlots, watch } from 'vue'
import { useRoute } from 'vue-router'

import { GUEST_FRAME_KEY, type ScrollOwner } from '@/platform/contracts'
import { translate as __ } from '@/platform/translation'
import { signInUrl } from '@/shell/guestFrame'

const suiteLogo = '/assets/suite/frontend/logo.svg'

type GuestRefusal = 'sign-in' | 'link'

withDefaults(defineProps<{ scroll?: ScrollOwner }>(), { scroll: 'shell' })

defineSlots<{ default?: () => unknown; uploads?: () => unknown }>()

const route = useRoute()
const slots = useSlots()
const refused = ref<GuestRefusal | null>(null)
const refusal = computed(() => refused.value ?? (slots.default ? null : 'sign-in'))

provide(GUEST_FRAME_KEY, {
  requireSignIn: () => {
    refused.value = 'sign-in'
  },
  reportUnavailableLink: () => {
    refused.value = 'link'
  },
})

watch(
  () => route.fullPath,
  () => {
    refused.value = null
  },
)

function signIn() {
  window.location.assign(signInUrl(route.fullPath))
}
</script>
