<template>
  <SidebarStorage
    v-if="isCritical"
    :used-percentage
    :label
    :limited="isLimited"
    :collapsed="isCollapsed"
  />
</template>

<script setup lang="ts">
import { useQuota } from '@/apps/mail/composables/useQuota'
import SidebarStorage from '@/components/SidebarStorage.vue'

const { isCollapsed } = defineProps<{ isCollapsed: boolean }>()

const { isLimited, isCritical, usedPercentage, label } = useQuota()
</script>
