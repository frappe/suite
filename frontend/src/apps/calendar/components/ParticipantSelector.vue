<script setup lang="ts">
import { refDebounced } from '@vueuse/core'
import {
  Avatar,
  Combobox,
  FormControl,
  toast,
  type ComboboxCustomOption,
  type ComboboxEmits,
} from 'frappe-ui'
import { computed, nextTick, ref, watch } from 'vue'

import { api, useQuery } from '@/api'
import EventParticipantList from '@/apps/calendar/components/EventParticipantList.vue'
import type { DisplayParticipant } from '@/apps/calendar/types/doctypes'
import { isEmail, newGuest } from '@/apps/calendar/utils'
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
    displayParticipants?: DisplayParticipant[]
    excludedEmails?: string[]
    inviteeStatus?: Record<string, InviteeStatus>
    variant?: 'dropdown' | 'inline'
    compact?: boolean
    quiet?: boolean
  }>(),
  {
    label: () => __('Participants'),
    placeholder: () => __('Enter participants'),
    excludedEmails: () => [],
    variant: 'dropdown',
  },
)

const participants = defineModel<DisplayParticipant[]>({ required: true })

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
const toOption = (contact: ContactSuggestion): ContactOption => ({
  ...contact,
  label: contact.email,
  value: contact.email,
  description: contact.name || undefined,
})
const contacts = computed<ContactOption[]>(() => (suggestions.data ?? []).map(toOption))

const SUGGESTED = 6
const recent = useQuery(api.mail.contacts.suggest, () =>
  props.variant === 'inline' && props.account
    ? { account: props.account, text: '', limit: SUGGESTED * 2 }
    : false,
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

const matches = computed<ContactOption[]>(() =>
  searchText.value
    ? contacts.value.filter(
        (option) => !normalizedExcludedEmails.value.includes(option.email.toLowerCase()),
      )
    : [],
)

const splitAddresses = (text: string) =>
  text
    .split(',')
    .map((address) => address.trim())
    .filter(Boolean)

const typedAddresses = computed(() => splitAddresses(searchText.value))
const isTypedValid = computed(
  () => typedAddresses.value.length > 0 && typedAddresses.value.every(isEmail),
)
const isTypedListed = computed(() => {
  if (typedAddresses.value.length !== 1) return false
  const typed = typedAddresses.value[0].toLowerCase()
  return (
    normalizedExcludedEmails.value.includes(typed) ||
    matches.value.some((option) => option.email.toLowerCase() === typed)
  )
})

const typedOption = computed<ComboboxCustomOption | null>(() => {
  if (!typedAddresses.value.length || isTypedListed.value) return null
  if (!isTypedValid.value && (matches.value.length || searchPending.value)) return null
  return {
    type: 'custom',
    key: 'typed-address',
    label: searchText.value.trim(),
    description: isTypedValid.value ? undefined : __('Not a valid email address'),
    disabled: !isTypedValid.value,
    onClick: () => {
      justSelectedOption.value = true
      addParticipants(typedAddresses.value.map((email) => ({ email })))
    },
  }
})
const options = computed(() =>
  typedOption.value ? [typedOption.value, ...matches.value] : matches.value,
)

const inlineMatches = computed<ContactOption[]>(() =>
  isTypedValid.value && typedAddresses.value.length === 1 && !isTypedListed.value
    ? [toOption({ email: typedAddresses.value[0] }), ...matches.value]
    : matches.value,
)
const inlineEmptyText = computed(() => {
  if (searchPending.value) return __('Loading...')
  return isTypedValid.value
    ? __('No matches. Press Enter to add this address.')
    : __('Not a valid email address')
})

const isSearching = computed(() => !!searchText.value)

const suggested = computed<ContactOption[]>(() =>
  (recent.data ?? [])
    .filter(
      (contact) =>
        !normalizedExcludedEmails.value.includes(contact.email.toLowerCase()) &&
        !isAdded(contact.email),
    )
    .slice(0, SUGGESTED)
    .map(toOption),
)
const rows = computed(() => (isSearching.value ? inlineMatches.value : suggested.value))

const addParticipants = (contacts: ContactSuggestion[]) => {
  const added: typeof participants.value = []
  const isTaken = (email: string) =>
    normalizedExcludedEmails.value.includes(email) ||
    [...visibleParticipants.value, ...added].some(
      (participant) => participant.email.toLowerCase() === email,
    )

  for (const contact of contacts) {
    const value = contact.email.trim()
    if (!value) continue
    if (!/^\S+@\S+\.\S+$/.test(value)) {
      toast.error(__('Invalid email address'))
      continue
    }
    if (isTaken(value.toLowerCase())) continue
    added.push({ ...newGuest(value, contact.name), user_image: contact.user_image })
  }

  if (added.length) participants.value = [...participants.value, ...added]
}

const selectSuggestion = (option: ContactOption) => {
  addParticipants([option])
  searchText.value = ''
}

const handleParticipantSelect = async (option: ComboboxEmits['update:selectedOption'][0]) => {
  if (!option || option.type === 'custom') return
  justSelectedOption.value = true
  addParticipants([
    { email: String(option.value), name: option.name, user_image: option.user_image },
  ])
  await nextTick()
  combobox.value?.clear()
}

const handleParticipantEnter = (e?: Event) => {
  if (justSelectedOption.value) return

  const target = e?.target
  const input = target instanceof HTMLInputElement ? target : undefined
  const text = input ? input.value : searchText.value
  addParticipants(splitAddresses(text).map((email) => ({ email })))

  if (input) input.value = ''
  searchText.value = ''
}

const handleParticipantPaste = (e: ClipboardEvent) => {
  const emails = (e.clipboardData?.getData('text') ?? '').split(/[\s,;]+/).filter(isEmail)
  if (emails.length < 2) return

  e.preventDefault()
  addParticipants(emails.map((email) => ({ email })))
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
        :class="quiet && '[&_[data-slot=chevron]]:hidden !bg-transparent !outline-none'"
        :options="options"
        :filterable="false"
        :loading="searchPending && !options.length"
        :placeholder="placeholder"
        :variant="quiet ? 'ghost' : undefined"
        @update:query="handleInput($event)"
        @update:selected-option="handleParticipantSelect($event)"
        @keyup.enter="handleParticipantEnter($event)"
        @paste="handleParticipantPaste"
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
        @paste="handleParticipantPaste"
      />
    </div>
    <div :class="compact ? '' : 'space-y-3'">
      <EventParticipantList
        v-if="variant !== 'inline' || !isSearching"
        :participants="visibleParticipants"
        :invitee-status="inviteeStatus"
        :compact="compact"
        @remove-participant="removeParticipant"
      />
      <div v-if="variant === 'inline' && (isSearching || rows.length)" class="space-y-3">
        <h4 v-if="!isSearching" class="text-sm-medium text-ink-gray-5">
          {{ __('Suggested') }}
        </h4>
        <button
          v-for="option in rows"
          :key="option.value"
          type="button"
          :disabled="isAdded(option.email)"
          class="flex w-full items-center gap-2 rounded-4 text-left enabled:hover:bg-surface-gray-2 disabled:cursor-default"
          @click="selectSuggestion(option)"
        >
          <Avatar
            :image="option.user_image ?? undefined"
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
        <p v-if="isSearching && !rows.length" class="px-2 py-1.5 text-p-sm text-ink-gray-5">
          {{ inlineEmptyText }}
        </p>
      </div>
    </div>
  </div>
</template>
