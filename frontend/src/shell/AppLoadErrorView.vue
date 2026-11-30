<template>
  <StatusPage
    role="alert"
    :title="__('This page did not load')"
    :description="__('Check your connection, then reload the page.')"
  >
    <Button variant="solid" @click="reload">{{ __('Reload') }}</Button>
    <Button variant="ghost" @click="goHome">{{ __('Go to Home') }}</Button>
  </StatusPage>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed } from 'vue'
import { useRoute } from 'vue-router'

import { translate as __ } from '@/platform/translation'
import StatusPage from '@/shell/StatusPage.vue'
import { isMobile } from '@/shell/useIsMobile'

const props = defineProps<{ phoneHome?: string }>()

const route = useRoute()

const home = computed(() => (isMobile.value && props.phoneHome) || '/home')

function reload() {
  const target = route.query.redirect
  const path = typeof target === 'string' && /^\/(?!\/)/.test(target) ? target : '/home'
  window.location.assign(path)
}

function goHome() {
  window.location.assign(home.value)
}
</script>
