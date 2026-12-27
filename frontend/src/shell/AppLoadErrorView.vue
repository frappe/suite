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

const RELOAD_BASE = 'https://suite.invalid'

function safeReloadPath(target: unknown): string {
  if (typeof target !== 'string' || !target.startsWith('/')) return '/home'
  try {
    const resolved = new URL(target, RELOAD_BASE)
    if (
      resolved.origin !== RELOAD_BASE ||
      !resolved.pathname.startsWith('/') ||
      resolved.pathname.startsWith('//')
    ) {
      return '/home'
    }
    const path = `${resolved.pathname}${resolved.search}${resolved.hash}`
    if (new URL(path, RELOAD_BASE).origin !== RELOAD_BASE) return '/home'
    return path
  } catch {
    return '/home'
  }
}

function reload() {
  window.location.assign(safeReloadPath(route.query.redirect))
}

function goHome() {
  window.location.assign(home.value)
}
</script>
