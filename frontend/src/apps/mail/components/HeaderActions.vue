<template>
  <div v-if="!isMobile" class="flex space-x-2">
    <ViewMenu v-if="viewMenu" :inbox="inbox" />
    <Button
      icon-left="lucide-pencil"
      :label="__('Compose')"
      :tooltip="__('Compose (C)')"
      @click="compose()"
    />
  </div>
</template>
<script setup lang="ts">
import { Button } from 'frappe-ui'
import { onMounted, onUnmounted } from 'vue'

import ViewMenu from '@/apps/mail/components/ViewMenu.vue'
import { useComposeMail, useScreenSize } from '@/apps/mail/utils/composables'

const { viewMenu = false, inbox = false } = defineProps<{
  viewMenu?: boolean
  inbox?: boolean
}>()

const { isMobile } = useScreenSize()
const { requestCompose } = useComposeMail()

const compose = () => requestCompose({})

const handleKeydown = (e: KeyboardEvent) => {
  const checkedEventTarget = e.target
  if (!(checkedEventTarget instanceof HTMLElement)) return

  const target = checkedEventTarget
  if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
    return
  if (!e.key) return

  const key = e.key.toLowerCase()

  if (key === 'c' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
    e.preventDefault()
    compose()
  }
}

onMounted(() => document.addEventListener('keydown', handleKeydown))
onUnmounted(() => document.removeEventListener('keydown', handleKeydown))
</script>
