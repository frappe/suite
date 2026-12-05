<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'

import { translate as __ } from '@/platform/translation'
import InviteStep from '@/shell/InviteStep.vue'

import TeamInviteStep from './TeamInviteStep.vue'

const { hasMailDirectory, domains } = defineProps<{
  hasMailDirectory: boolean
  domains: readonly string[]
}>()
const emit = defineEmits<{ sent: [summary: string] }>()

const teamInvite = useTemplateRef<InstanceType<typeof TeamInviteStep>>('teamInvite')
const selfHostedInvite = useTemplateRef<InstanceType<typeof InviteStep>>('selfHostedInvite')

const working = computed(() =>
  Boolean(hasMailDirectory ? teamInvite.value?.working : selfHostedInvite.value?.loading),
)
const canSubmit = computed(() =>
  Boolean(hasMailDirectory ? teamInvite.value?.canSubmit : selfHostedInvite.value?.canSubmit),
)

async function submit(): Promise<void> {
  if (hasMailDirectory) await teamInvite.value?.submit()
  else await selfHostedInvite.value?.submit()
}

function onTeamSent(count: number): void {
  emit('sent', count === 1 ? __('1 invitation sent') : __('{0} invitations sent', [count]))
}

defineExpose({ working, canSubmit, submit })
</script>

<template>
  <TeamInviteStep v-if="hasMailDirectory" ref="teamInvite" :domains="domains" @sent="onTeamSent" />
  <InviteStep
    v-else
    ref="selfHostedInvite"
    :description="__('Separate addresses with commas. Everyone joins as a Normal User.')"
    @sent="(summary) => emit('sent', summary)"
  />
</template>
