<script setup lang="ts">
import StorageLimitDialog from './StorageLimitDialog.vue'

const show = defineModel<boolean>({ required: true })
defineProps<{ member: { name: string } }>()
const emit = defineEmits<{ reload: [] }>()
</script>

<template>
  <StorageLimitDialog v-model:open="show" :users="[member.name]" @saved="emit('reload')" />
</template>
