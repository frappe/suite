<script setup lang="ts">
import { TextInput } from 'frappe-ui'
import { computed, ref } from 'vue'

import { GUEST_NAME_LIMIT, type GuestCommentName } from '@/apps/drive/client/guestName'
import { translate as __ } from '@/platform/translation'

import MentionTextarea from './MentionTextarea.vue'
import PersonAvatar from './PersonAvatar.vue'

defineOptions({ inheritAttrs: false })

const OPEN_ROWS = 2

const props = defineProps<{
  guest: GuestCommentName
  me: { user: string; name: string; image?: string }
  isOpen?: boolean
}>()
const text = defineModel<string>({ required: true })
const isFocused = defineModel<boolean>('isFocused', { default: false })

const box = ref<{ focus(): void } | null>(null)
const { shown: isGuestShown, text: guestName, maxLength: guestNameMaxLength } = props.guest
const rows = computed(() => (props.isOpen ? OPEN_ROWS : 1))
const boxClass = computed(() => (props.isOpen ? '' : '!min-h-0'))
const guestNameHint = computed(() => {
  if (props.guest.atLimit.value) {
    return __('Names can have up to {0} characters.', [GUEST_NAME_LIMIT])
  }

  return __('Optional. Shown with your comments.')
})

function noteFocus(isNowFocused: boolean) {
  isFocused.value = isNowFocused
}

defineExpose({ focus: () => box.value?.focus() })
</script>

<template>
  <TextInput
    v-if="isGuestShown"
    v-model="guestName"
    class="pb-3"
    :label="__('Your name')"
    :placeholder="__('Guest')"
    autocomplete="name"
    :maxlength="guestNameMaxLength"
    :description="guestNameHint"
  />
  <div class="flex gap-2">
    <PersonAvatar v-bind="me" class="mt-[7px] shrink-0" />
    <div class="min-w-0 flex-1 space-y-2">
      <MentionTextarea
        ref="box"
        v-model="text"
        v-bind="$attrs"
        :rows
        is-list-above
        :class="boxClass"
        @focus="noteFocus(true)"
        @blur="noteFocus(false)"
      />
      <slot />
    </div>
  </div>
</template>
