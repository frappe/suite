<template>
  <Combobox
    v-model:open="showSuggestions"
    :model-value="model"
    :label="label"
    :options="options"
    placeholder=""
    :open-on-click="false"
    @update:model-value="model = typeof $event === 'string' ? $event : ''"
    @update:query="search"
  >
    <template #item-prefix="{ item, query }">
      <Avatar :image="item.image" :label="item.label || query" size="sm" />
    </template>
    <template #item-label="{ item }">
      <ContactOption
        :contact="{
          email: typeof item.value === 'string' ? item.value : '',
          display_name: item.display_name,
        }"
        :query="searchText"
      />
    </template>
    <template #item-create="{ query }"> {{ query }} </template>
  </Combobox>
</template>

<script setup lang="ts">
import { refDebounced } from '@vueuse/core'
import { Avatar, Combobox } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import { api, useQuery } from '@/api'
import ContactOption from '@/apps/mail/components/Controls/ContactOption.vue'
import { userStore } from '@/apps/mail/stores/user'

const props = defineProps<{ label: string; account?: string }>()
const model = defineModel<string>({ required: true })

let mailUser: ReturnType<typeof userStore> | undefined
const searchAccount = () => props.account ?? (mailUser ??= userStore()).accountId

const searchText = ref('')
const debouncedSearch = refDebounced(searchText, 300)
const showSuggestions = ref(false)
const contactSearch = useQuery(api.mail.contacts.suggest, () =>
  debouncedSearch.value ? { account: searchAccount(), text: debouncedSearch.value } : false,
)
const contacts = computed(() =>
  (contactSearch.data ?? []).map((contact) => ({
    value: contact.email,
    label: contact.name || contact.email,
    email: contact.email,
    display_name: contact.name || '',
    image: contact.user_image ?? undefined,
  })),
)
function search(text: string) {
  searchText.value = text
  if (!text) showSuggestions.value = false
}

watch(showSuggestions, (open) => {
  if (open && !searchText.value) showSuggestions.value = false
})

const options = computed(() => {
  if (!searchText.value) return []
  return [
    ...contacts.value,
    {
      type: 'custom' as const,
      key: 'create-contact',
      label: searchText.value,
      slot: 'create',
      condition: () => !contacts.value.length,
      onClick: ({ query }: { query: string }) => {
        model.value = query
      },
    },
  ]
})
</script>
