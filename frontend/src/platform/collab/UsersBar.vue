<template>
  <DefineFace v-slot="{ user }">
    <Tooltip :text="tooltipOf(user)">
      <Avatar
        v-if="user.avatar"
        class="peer-avatar"
        :size="'sm'"
        :image="user.avatar"
        :label="user.name"
      />
      <span
        v-else
        class="peer-colour peer-chip peer-initials"
        :class="{ 'peer-ring': onPick }"
        :style="peerColourStyle(user)"
      >
        {{ initialsOf(user.name) }}
      </span>
    </Tooltip>
  </DefineFace>
  <DefineMore>
    <Tooltip :text="moreUsersLabel">
      <div class="peer-chip bg-surface-gray-2 text-ink-gray-5">+{{ hiddenCount }}</div>
    </Tooltip>
  </DefineMore>
  <DefineItem v-slot="{ item }">
    <div
      class="flex items-center gap-2 py-1.5 px-2 rounded-4 cursor-pointer hover:bg-surface-gray-1 focus:outline-none"
    >
      <Avatar
        v-if="item.person.avatar"
        :size="'md'"
        :image="item.person.avatar"
        :label="item.person.name"
      />
      <span
        v-else
        class="peer-colour peer-chip peer-chip-md peer-initials"
        :style="peerColourStyle(item.person)"
        aria-hidden="true"
      >
        {{ initialsOf(item.person.name) }}
      </span>
      <div class="text-sm text-ink-gray-8 mr-4 flex flex-col gap-0.5">
        <span>{{ item.person.name }}</span>
        <span v-if="emailOf(item.person)" class="text-xs text-ink-gray-5">{{
          emailOf(item.person)
        }}</span>
      </div>
    </div>
  </DefineItem>

  <div v-if="onPick" class="flex h-7 items-center gap-0.5 px-1">
    <button
      v-for="user in shownUsers"
      :key="user.id"
      type="button"
      class="peer-slot flex items-center rounded-full cursor-pointer"
      :class="{ 'peer-idle': isIdle(user) }"
      :aria-label="__('Go to {0}', [user.name])"
      @click="onPick(user.id)"
    >
      <ReuseFace :user="user" />
    </button>
    <Dropdown v-if="hasHiddenUsers" align="end" :options="menuItems">
      <template #default>
        <button
          type="button"
          class="flex h-7 items-center rounded-4 cursor-pointer"
          :aria-label="buttonLabel"
        >
          <ReuseMore />
        </button>
      </template>
      <template #item="{ item }">
        <ReuseItem :item="item" />
      </template>
    </Dropdown>
  </div>
  <Dropdown v-else align="end" :options="menuItems">
    <template #default>
      <button
        type="button"
        class="flex h-7 min-w-7 items-center justify-center gap-0.5 rounded-4 px-1 cursor-pointer"
        :aria-label="buttonLabel"
      >
        <div
          v-for="user in shownUsers"
          :key="user.name"
          class="peer-slot flex items-center rounded-full"
          :class="{ 'peer-idle': isIdle(user) }"
        >
          <ReuseFace :user="user" />
        </div>
        <ReuseMore v-if="hasHiddenUsers" />
      </button>
    </template>
    <template #item="{ item }">
      <ReuseItem :item="item" />
    </template>
  </Dropdown>
</template>
<script setup lang="ts">
import './peers.css'

import { createReusableTemplate } from '@vueuse/core'
import { Avatar, Dropdown, Tooltip } from 'frappe-ui'
import { computed, onBeforeUnmount, ref } from 'vue'

import { colourStyle, type PeerColour } from '@/platform/collab/colours'
import { getUser } from '@/platform/collab/names'
import { initialsOf } from '@/platform/collab/peers'
import { translate as __ } from '@/platform/translation'

interface Person {
  id: string
  name: string
  avatar?: string
  colour?: PeerColour
  color?: string
  idleSince: number | null
}

const props = defineProps<{ users: Person[]; onPick?: (id: string) => void }>()

const [DefineFace, ReuseFace] = createReusableTemplate<{ user: Person }>()
const [DefineMore, ReuseMore] = createReusableTemplate()
const [DefineItem, ReuseItem] = createReusableTemplate<{
  item: { label: string; value: string; person: Person }
}>()

const MINUTE_MS = 60_000
const TICK_MS = 30_000
const SHOWN_USERS = 3
const now = ref(Date.now())
function tick() {
  now.value = Date.now()
}

const ticker = setInterval(tick, TICK_MS)
onBeforeUnmount(() => clearInterval(ticker))

const buttonLabel = computed(() => {
  if (props.users.length === 1) {
    return __('{0} is here', [props.users[0].name])
  }

  return __('{0} other people here', [props.users.length])
})

const menuItems = computed(() =>
  props.users.map((user) => ({
    label: user.name,
    value: user.id,
    person: user,
    onClick: props.onPick && (() => props.onPick?.(user.id)),
  })),
)
const shownUsers = computed(() => props.users.slice(0, SHOWN_USERS))
const hiddenCount = computed(() => props.users.length - SHOWN_USERS)
const hasHiddenUsers = computed(() => hiddenCount.value > 0)

const moreUsersLabel = computed(() => {
  if (hiddenCount.value === 1) {
    return __('1 more user')
  }

  return __('{0} more users', [hiddenCount.value])
})

function isIdle(user: Person) {
  return user.idleSince !== null
}

function tooltipOf(user: Person) {
  if (user.idleSince === null) {
    return user.name
  }

  const minutes = Math.max(1, Math.floor((now.value - user.idleSince) / MINUTE_MS))
  return __('{0} · Idle for {1} min', [user.name, minutes])
}

function emailOf(user: Person) {
  const email = getUser(user.id)?.email
  return email && email !== user.name ? email : ''
}

function peerColourStyle(user: Person) {
  if (user.colour) {
    return colourStyle(user.colour)
  }

  return {
    '--peer-light': user.color,
    '--peer-dark': user.color,
    '--peer-light-tint': user.color,
    '--peer-dark-tint': user.color,
    '--peer-light-ink': '#ffffff',
    '--peer-dark-ink': '#ffffff',
  }
}
</script>

<style scoped>
.peer-idle {
  opacity: 0.45;
}

.peer-avatar {
  border-radius: 50%;
}

.peer-chip {
  align-items: center;
  border-radius: 50%;
  display: inline-flex;
  flex-shrink: 0;
  font-size: 10px;
  font-weight: 500;
  height: 20px;
  justify-content: center;
  width: 20px;
}

.peer-ring {
  box-shadow: inset 0 0 0 1.5px var(--peer-solid);
}

.peer-chip-md {
  font-size: 11px;
  height: 24px;
  width: 24px;
}

.peer-initials {
  background-color: var(--peer-tint);
  color: var(--peer-ink);
}
</style>
