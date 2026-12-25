<template>
  <CommandPaletteGroup v-if="suggestions.length">
    <CommandPaletteItem
      v-for="suggestion in suggestions"
      :key="`${suggestion.resultType}-${suggestion.value}`"
      :value="suggestion"
      :class="
        suggestion.resultType === 'mail-contact' &&
        '[&_[data-slot=command-palette-item-label]]:flex-1'
      "
    >
      <template #prefix>
        <Avatar
          v-if="suggestion.resultType === 'mail-contact'"
          :image="suggestion.user_image"
          :label="suggestion.name || suggestion.email"
          :size="roomy ? 'lg' : 'sm'"
          class="mr-3 shrink-0"
        />
        <span
          v-else
          class="mr-3 flex shrink-0 items-center justify-center text-ink-gray-7"
          :class="roomy ? 'size-5' : 'size-4'"
        >
          <NamedIcon
            :name="suggestion.icon"
            :class="[roomy ? 'size-5' : 'size-4', suggestion.iconClass]"
          />
        </span>
      </template>
      <ContactOption
        v-if="suggestion.resultType === 'mail-contact'"
        :contact="{ email: suggestion.email, display_name: suggestion.name }"
      />
      <span v-else class="truncate">{{ suggestion.label }}</span>
    </CommandPaletteItem>
  </CommandPaletteGroup>
</template>

<script setup lang="ts">
import { Avatar } from 'frappe-ui'
import { CommandPaletteGroup, CommandPaletteItem } from 'frappe-ui/experimental'

import ContactOption from '@/apps/mail/components/Controls/ContactOption.vue'
import { NamedIcon } from '@/platform/named-icon'

import type { MailContactSuggestion, MailFilterSuggestion } from './types'

defineProps<{
  suggestions: (MailContactSuggestion | MailFilterSuggestion)[]
  roomy?: boolean
}>()
</script>
