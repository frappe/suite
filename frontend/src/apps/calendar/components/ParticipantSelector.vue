<script setup lang="ts">
import { refDebounced } from '@vueuse/core'
import { Avatar, Combobox, FormControl, toast, type ComboboxEmits } from 'frappe-ui'
import { computed, nextTick, ref, watch } from 'vue'

import { api, useQuery } from '@/api'
import EventParticipantList from '@/apps/calendar/components/EventParticipantList.vue'
import { newGuest } from '@/apps/calendar/utils'
import type { InviteeStatus } from '@/apps/calendar/utils/availability'
import { extractNameFromEmail } from '@/apps/calendar/utils/format'

interface ContactSuggestion {
  name?: string | null
  email: string
  user_image?: string | null
}

interface ContactOption extends ContactSuggestion {
  label: string
  value: string
  description?: string
}

const props = withDefaults(
  defineProps<{
    account?: string
    label?: string
    placeholder?: string
    displayParticipants?: any[]
    excludedEmails?: string[]
    inviteeStatus?: Record<string, InviteeStatus>
    variant?: 'dropdown' | 'inline'
    compact?: boolean
  }>(),
  {
    label: () => __('Participants'),
    placeholder: () => __('Enter participants'),
    excludedEmails: () => [],
    variant: 'dropdown',
  },
)

const participants = defineModel<any[]>({ required: true })

const visibleParticipants = computed(() => props.displayParticipants || participants.value)
const normalizedExcludedEmails = computed(() =>
  props.excludedEmails.map((email) => email.toLowerCase()),
)

const searchText = ref('')
const debouncedSearch = refDebounced(searchText, 300)
const suggestions = useQuery(api.mail.contacts.suggest, () =>
  props.account && debouncedSearch.value && debouncedSearch.value === searchText.value
    ? { account: props.account, text: debouncedSearch.value }
    : false,
)
const searchPending = computed(
  () =>
    !!searchText.value && (debouncedSearch.value !== searchText.value || suggestions.isFetching),
)
const contacts = computed<ContactOption[]>(() =>
  (suggestions.data ?? []).map((contact) => ({
    ...contact,
    label: contact.email,
    value: contact.email,
    description: contact.name || undefined,
  })),
)

const combobox = ref<{ clear: () => void } | null>(null)
const showSuggestions = ref(false)

watch(showSuggestions, (open) => {
  if (open && !searchText.value) showSuggestions.value = false
})

const justSelectedOption = ref(false)

const handleInput = (text: string) => {
  justSelectedOption.value = false
  searchText.value = text
  if (!text) showSuggestions.value = false
}

const isAdded = (email: string) =>
  visibleParticipants.value.some(
    (participant) => participant.email.toLowerCase() === email.toLowerCase(),
  )

const options = computed<ContactOption[]>(() =>
  searchText.value
    ? (contacts.value || []).filter(
        (option) => !normalizedExcludedEmails.value.includes(option.email.toLowerCase()),
      )
    : [],
)

const isSearching = computed(() => !!searchText.value)

const addParticipant = (email: string, contact?: ContactSuggestion) => {
  const value = email?.trim()
  if (!value) return
  if (!/^\S+@\S+\.\S+$/.test(value)) {
    toast.error(__('Invalid email address'))
    return
  }

  const normalizedEmail = value.toLowerCase()
  if (normalizedExcludedEmails.value.includes(normalizedEmail)) return
  if (
    visibleParticipants.value.some(
      (participant) => participant.email.toLowerCase() === normalizedEmail,
    )
  )
    return

  participants.value = [
    ...participants.value,
    { ...newGuest(value, contact?.name), user_image: contact?.user_image },
  ]
}

const selectSuggestion = (option: ContactOption) => {
  addParticipant(option.email, option)
  searchText.value = ''
}

const handleParticipantSelect = async (option: ComboboxEmits['update:selectedOption'][0]) => {
  if (!option || option.type === 'custom') return
  justSelectedOption.value = true
  const email = String(option.value)
  addParticipant(email, { email, name: option.name, user_image: option.user_image })
  await nextTick()
  combobox.value?.clear()
}

const handleParticipantEnter = (e?: Event) => {
  if (justSelectedOption.value) return

  const target = e?.target
  const input = target instanceof HTMLInputElement ? target : undefined
  const text = input ? input.value : searchText.value
  text
    .split(',')
    .map((email) => email.trim())
    .filter(Boolean)
    .forEach((email) => addParticipant(email))

  if (input) input.value = ''
  searchText.value = ''
}

const removeParticipant = (email: string) => {
  participants.value = participants.value.filter((participant) => participant.email !== email)
}
</script>

<template>
  <div :class="compact ? 'space-y-2' : 'space-y-4'">
    <div>
      <h3 v-if="label" class="text-base-medium mb-2 text-ink-gray-8">{{ label }}</h3>
      <Combobox
        v-if="variant === 'dropdown'"
        ref="combobox"
        v-model:open="showSuggestions"
        class="w-full"
        :options="options"
        :filterable="false"
        :placeholder="placeholder"
        @update:query="handleInput($event)"
        @update:selected-option="handleParticipantSelect($event)"
        @keyup.enter="handleParticipantEnter($event)"
      >
        <template #item-prefix="{ item }">
          <Avatar :image="item.user_image" :label="item.description || item.label" size="md" />
        </template>
      </Combobox>
      <FormControl
        v-else
        v-model="searchText"
        type="text"
        :placeholder="placeholder"
        autocomplete="off"
        @keyup.enter="handleParticipantEnter()"
      />
    </div>
    <div :class="compact ? '' : 'space-y-3'">
      <template v-if="variant === 'inline' && isSearching">
        <button
          v-for="option in options"
          :key="option.value"
          type="button"
          :disabled="isAdded(option.email)"
          class="flex w-full items-center gap-2 rounded-4 text-left enabled:hover:bg-surface-gray-2 disabled:cursor-default"
          @click="selectSuggestion(option)"
        >
          <Avatar
            :image="option.user_image"
            :label="option.description || option.label"
            size="lg"
          />
          <span class="flex min-w-0 flex-1 flex-col space-y-0.5">
            <span class="truncate text-sm-medium text-ink-gray-8">
              {{ extractNameFromEmail(option.description || option.label) }}
            </span>
            <span class="truncate text-p-sm text-ink-gray-5">{{ option.label }}</span>
          </span>
          <span v-if="isAdded(option.email)" class="shrink-0 text-p-sm text-ink-gray-5">
            {{ __('Added') }}
          </span>
        </button>
        <p v-if="!options.length" class="px-2 py-1.5 text-p-sm text-ink-gray-5">
          {{
            searchPending ? __('Loading...') : __('No matches. Press Enter to add this address.')
          }}
        </p>
      </template>
      <EventParticipantList
        v-else
        :participants="visibleParticipants"
        :invitee-status="inviteeStatus"
        :compact="compact"
        @remove-participant="removeParticipant"
      />
    </div>
  </div>
</template>
