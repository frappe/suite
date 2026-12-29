<template>
  <section v-if="accounts.length" class="flex flex-col gap-2" :aria-label="__('Continue as')">
    <p class="text-sm text-ink-gray-5">{{ __('Continue as') }}</p>
    <ul class="divide-y divide-outline-gray-2 rounded-6 border border-outline-gray-2">
      <li v-for="account in accounts" :key="account.user">
        <button
          type="button"
          class="flex w-full items-center gap-3 px-3 py-2.5 text-left first:rounded-t-6 last:rounded-b-6 hover:bg-surface-gray-2 focus-visible:focus-ring disabled:opacity-60"
          :disabled="switching !== null"
          @click="continueAs(account)"
        >
          <Avatar size="lg" :label="account.full_name" :image="account.user_image ?? undefined" />
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="truncate text-base-medium text-ink-gray-8">{{ account.full_name }}</span>
            <span class="truncate text-sm text-ink-gray-5">{{ account.email }}</span>
          </span>
          <span
            v-if="switching === account.n"
            class="lucide-loader-circle size-4 shrink-0 animate-spin text-ink-gray-5"
            aria-hidden="true"
          />
        </button>
      </li>
    </ul>
    <ErrorMessage :message="errorMessage" />
    <p class="mt-2 text-center text-sm text-ink-gray-5" role="separator">{{ __('or') }}</p>
  </section>
</template>

<script setup lang="ts">
import { Avatar, ErrorMessage } from 'frappe-ui'
import { computed, ref } from 'vue'

import { api, useQuery, type OutputOf } from '@/api'
import { useSession } from '@/platform/session'
import { translate as __ } from '@/platform/translation'
import { TransportError } from '@/platform/transport'

type SignedInAccount = OutputOf<typeof api.suite.signedInAccounts.list>[number]

const { destination } = defineProps<{ destination: string }>()

const session = useSession()
const signedIn = useQuery(api.suite.signedInAccounts.list, {})
const accounts = computed(() =>
  (signedIn.data ?? []).filter(
    (account): account is SignedInAccount & { n: number } => account.n !== null,
  ),
)
const switching = ref<number | null>(null)
const errorMessage = ref('')

async function continueAs(account: SignedInAccount & { n: number }) {
  errorMessage.value = ''
  switching.value = account.n
  try {
    await session.switchAccount(account.n)
    window.location.assign(destination)
  } catch (error) {
    switching.value = null
    errorMessage.value =
      error instanceof TransportError && error.type === 'ValidationError'
        ? error.message
        : __('Could not continue as {0}. Try again.', [account.full_name])
    void signedIn.refetch()
  }
}
</script>
