<template>
  <Tooltip v-if="refusal" :text="refusal">
    <span class="inline-flex">
      <Button
        variant="ghost"
        v-bind="$attrs"
        class="pointer-events-none"
        disabled
        :aria-label="refusal"
      >
        <template #icon>
          <span class="lucide-smile-plus text-ink-gray-5 icon" aria-hidden="true" />
        </template>
      </Button>
    </span>
  </Tooltip>
  <EmojiPicker v-else v-model="picked" v-model:reaction="shortPalette" open-on-hover>
    <template #default="{ press, hover }">
      <Button
        variant="ghost"
        v-bind="{ ...$attrs, ...hover }"
        :aria-label="__('Add reaction')"
        @click="press"
      >
        <template #icon>
          <span class="lucide-smile-plus text-ink-gray-5 icon" aria-hidden="true" />
        </template>
      </Button>
    </template>
  </EmojiPicker>
</template>

<script setup lang="ts">
import { Button, Tooltip } from 'frappe-ui'
import { ref, watch } from 'vue'

import EmojiPicker from '@/platform/emoji-picker/EmojiPicker.vue'

defineOptions({ inheritAttrs: false })

defineProps<{ refusal?: string | null }>()

const emit = defineEmits<{ pick: [emoji: string] }>()

const shortPalette = ref<boolean | undefined>(true)

const picked = ref<string>()
watch(picked, (emoji) => {
  if (!emoji) return
  picked.value = undefined
  emit('pick', emoji)
})
</script>
