<template>
  <Alert
    v-if="sentTo"
    theme="green"
    :title="__('Check your inbox')"
    :description="
      __('If {0} can sign up, we sent it a link to finish. The link expires in 3 days.', [sentTo])
    "
  />
  <form v-else class="flex flex-col space-y-4" @submit.prevent="submit">
    <FormControl
      v-model="email"
      type="email"
      :label="__('Email address')"
      :placeholder="domains.length ? __('you@{0}', [domains[0]]) : undefined"
      :description="
        domains.length ? __('Sign up with your email at {0}.', [domains.join(', ')]) : undefined
      "
      autocomplete="email"
      class="w-full"
      required
    />
    <ErrorMessage :message="errorMessage" />
    <Button variant="solid" :label="__('Sign up')" :loading="request.isPending" type="submit" />
  </form>
</template>

<script setup lang="ts">
import { Alert, Button, ErrorMessage, FormControl } from 'frappe-ui'
import { computed, ref } from 'vue'

import { api, useMutation } from '@/api'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

const { domains } = defineProps<{ domains: string[] }>()

const email = ref('')
const sentTo = ref('')
const request = useMutation(api.suite.signup.request, { silent: true })
const errorMessage = computed(() => {
  const error = request.error
  if (error instanceof TransportError && error.type === 'OutgoingEmailError')
    return __('This site cannot send mail yet. Ask its administrator to set up outgoing mail.')
  return error?.message ?? ''
})

async function submit() {
  const address = email.value.trim()
  if (!address || request.isPending) return
  try {
    await request.run({ email: address })
  } catch {
    return
  }
  sentTo.value = address
}
</script>
