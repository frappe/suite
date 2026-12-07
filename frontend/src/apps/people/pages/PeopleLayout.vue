<template>
  <div v-if="store.accountId" class="flex h-full min-h-0 flex-col text-base">
    <AppSidebar />
    <router-view />
  </div>
</template>

<script setup lang="ts">
import { watch } from 'vue'
import { useRoute } from 'vue-router'

import AppSidebar from '@/apps/people/components/AppSidebar.vue'
import { userStore } from '@/apps/people/stores/user'

const store = userStore()
const route = useRoute()
watch(
  () => route.params.accountId,
  (accountId) => {
    if (typeof accountId === 'string')
      store.resolveAccount(store.userResource.data?.accounts, accountId)
  },
)
</script>
