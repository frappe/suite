<template>
  <ProfileSettings>
    <FrappeAccountRow v-if="session.capabilities.value.frappeAccount" />
  </ProfileSettings>
</template>

<script setup lang="ts">
import FrappeAccountRow from '@/composition/FrappeAccountRow.vue'
import { useSession } from '@/platform/session'
import ProfileSettings from '@/shell/settings/ProfileSettings.vue'

const session = useSession()
</script>
