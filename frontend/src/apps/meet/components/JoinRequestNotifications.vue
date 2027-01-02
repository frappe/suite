<template>
  <Teleport to="body">
    <div
      v-if="joinRequests.length > 0"
      class="pointer-events-none fixed right-4 top-[calc(3.75rem+env(safe-area-inset-top))] z-50 max-h-[calc(100dvh-8.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-[calc(100%-2rem)] max-w-96 overflow-y-auto"
    >
      <TransitionGroup name="notification" tag="div" class="relative space-y-2">
        <div
          v-for="request in joinRequests"
          :key="request.user_id"
          :data-testid="`join-request-${request.user_id}`"
          class="pointer-events-auto rounded-6 border border-outline-gray-2 bg-surface-gray-1 p-4 shadow-lg"
        >
          <div class="flex items-start justify-between mb-4">
            <div class="flex items-center space-x-3 flex-1 min-w-0">
              <MeetAvatar
                size="2xl"
                :image="request.user_image"
                :label="request.user_name || request.user_id"
              />

              <div class="flex-1 min-w-0">
                <p class="text-sm text-ink-gray-7">
                  {{ __('{0} wants to join the meeting').split('{0}')[0] }}
                  <span class="font-semibold text-ink-gray-9">
                    {{ request.user_name || request.user_id }}
                  </span>
                  {{ __('{0} wants to join the meeting').split('{0}')[1] }}
                </p>
              </div>
            </div>

            <Button
              variant="ghost"
              theme="gray"
              size="sm"
              :tooltip="__('Dismiss request')"
              class="-mr-1 -mt-1 ml-4"
              @click="forceHide(request.user_id)"
            >
              <template #icon>
                <span class="lucide-x w-4 h-4" aria-hidden="true" />
              </template>
            </Button>
          </div>

          <div class="flex space-x-2">
            <Button
              size="sm"
              variant="solid"
              class="flex-1"
              @click="$emit('approve-user', request.user_id)"
            >
              <template #prefix>
                <span class="lucide-check w-3 h-3 mr-1" aria-hidden="true" />
              </template>
              {{ __('Admit') }}
            </Button>
            <Button size="sm" class="flex-1" @click="$emit('reject-user', request.user_id)">
              <template #prefix>
                <span class="lucide-x w-3 h-3 mr-1" aria-hidden="true" />
              </template>
              {{ __('Deny') }}
            </Button>
          </div>
        </div>
      </TransitionGroup>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { Button } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

import { translate as __ } from '@/platform/translation'

import MeetAvatar from './MeetAvatar.vue'

interface WaitingUser {
  user_id: string
  user_name?: string
  user_image?: string
}

const props = defineProps<{
  waitingUsers?: WaitingUser[] | { value: WaitingUser[] }
  maxVisible?: number
}>()

defineEmits<{
  'approve-user': [userId: string]
  'reject-user': [userId: string]
  'view-all-requests': []
}>()

const dismissedRequests = ref<string[]>([])

const resolvedWaitingUsers = computed<WaitingUser[]>(() => {
  const users = props.waitingUsers
  if (!users) return []
  if (Array.isArray(users)) return users
  return users.value || []
})

const joinRequests = computed(() => {
  const requests = resolvedWaitingUsers.value.filter(
    (user) => !dismissedRequests.value.includes(user.user_id),
  )
  const visible = props.maxVisible === undefined ? requests : requests.slice(-props.maxVisible)
  return visible.reverse()
})

const forceHide = (userId: string) => {
  if (!dismissedRequests.value.includes(userId)) {
    dismissedRequests.value.push(userId)
  }
}

defineExpose({ forceHide })

const previousWaitingUsers = ref<WaitingUser[]>([])
watch(
  () => resolvedWaitingUsers.value,
  (newUsersArray, oldUsersArray) => {
    if (oldUsersArray && newUsersArray.length < oldUsersArray.length) {
      const currentUserIds = new Set(newUsersArray.map((u) => u.user_id))
      dismissedRequests.value = dismissedRequests.value.filter((id) => currentUserIds.has(id))
    }
    previousWaitingUsers.value = [...newUsersArray]
  },
  { immediate: true },
)
</script>

<style scoped>
.notification-enter-active,
.notification-leave-active {
  transition: all 0.4s ease;
}

.notification-leave-active {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 10;
  width: 100%;
}

.notification-enter-from,
.notification-leave-to {
  opacity: 0;
  transform: translateX(100%) scale(0.95);
}

.notification-move {
  transition: transform 0.4s ease;
}
</style>
