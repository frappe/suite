<template>
  <div class="flex items-center gap-2">
    <template v-for="(group, index) in groups" :key="group.key">
      <Divider v-if="index" v-bind="GROUP_LINE" />
      <div class="flex items-center space-x-2">
        <template v-if="group.key === 'filing'">
          <Dropdown v-for="menu in filing" :key="menu.label" :options="menu.options">
            <Button variant="ghost" :tooltip="menu.label" :aria-label="menu.label">
              <template #icon>
                <span :class="menu.icon" class="icon" aria-hidden="true" />
              </template>
            </Button>
          </Dropdown>
        </template>
        <Dropdown
          v-else-if="group.key === 'folded'"
          v-model:open="foldedOpen"
          :options="foldedOptions"
        >
          <Button variant="ghost" :tooltip="__('Actions')" :aria-label="__('Actions')">
            <template #icon>
              <span class="lucide-ellipsis icon" aria-hidden="true" />
            </template>
          </Button>
        </Dropdown>
        <template v-else>
          <component
            :is="action.menu ?? Passthrough"
            v-for="action in group.actions"
            :key="action.label"
          >
            <Button
              :tooltip="action.label"
              :aria-label="action.label"
              variant="ghost"
              @click="action.menu ? undefined : action.onClick()"
            >
              <template #icon>
                <span :class="action.icon" class="icon" aria-hidden="true" />
              </template>
            </Button>
          </component>
        </template>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { Button, Divider, Dropdown } from 'frappe-ui'
import { computed, ref, type FunctionalComponent } from 'vue'

import { foldedToolbar, type FilingMenu, type SelectAction } from '@/apps/mail/utils/selectActions'
import { GROUP_LINE } from '@/apps/mail/utils/toolbarGroups'

const {
  actions,
  filing = [],
  collapsed = false,
} = defineProps<{
  actions: SelectAction[]
  filing?: FilingMenu[]
  collapsed?: boolean
}>()

const shownIn = (key: SelectAction['group']) =>
  actions.filter((action) => action.group === key && action.condition())

const folded = computed(() => foldedToolbar(actions, filing))

type Group = { key: SelectAction['group'] | 'filing' | 'kept' | 'folded'; actions: SelectAction[] }
const groups = computed(() => {
  if (collapsed) {
    const all: Group[] = [
      { key: 'kept', actions: folded.value.buttons },
      { key: 'folded', actions: [] },
    ]
    return all.filter((group) =>
      group.key === 'folded' ? folded.value.menu.length : group.actions.length,
    )
  }
  const all: Group[] = [
    { key: 'act', actions: shownIn('act') },
    { key: 'filing', actions: [] },
    { key: 'later', actions: shownIn('later') },
    { key: 'selection', actions: shownIn('selection') },
  ]
  return all.filter((group) => (group.key === 'filing' ? filing.length : group.actions.length))
})

const foldedOpen = ref(false)
const foldedItem = (entry: SelectAction | FilingMenu) => {
  if ('options' in entry) return { label: entry.label, icon: entry.icon, submenu: entry.options }
  const { label, icon, onClick, menu, submenu } = entry
  return submenu
    ? { label, icon, submenu: foldedOpen.value ? submenu() : [] }
    : { label: menu ? __('{0}…', [label]) : label, icon, onClick }
}
const foldedOptions = computed(() =>
  folded.value.menu.map((entries) => ({
    group: '',
    hideLabel: true,
    options: entries.map(foldedItem),
  })),
)

const Passthrough: FunctionalComponent = (_, { slots }) => slots.default?.()
</script>
