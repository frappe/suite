<template>
  <nav ref="nav" class="sn-menubar" :aria-label="__('Spreadsheet menus')">
    <MenubarRoot v-for="bar in bars" :key="bar.class" v-model="openMenu" loop :class="bar.class">
      <MenubarMenu v-for="menu in bar.menus" :key="menu.key" :value="menu.key">
        <MenubarTrigger as-child>
          <Button
            class="sn-menubar-trigger"
            variant="ghost"
            size="sm"
            :icon-left="menu.icon"
            :label="menu.label"
            :data-menu="menu.key"
          />
        </MenubarTrigger>
        <MenubarPortal :to="portalTarget">
          <MenubarContent
            data-slot="content"
            data-motion="instant"
            :class="menuClasses.content"
            align="start"
            :side-offset="4"
            :collision-padding="WINDOW_MARGIN"
            @close-auto-focus="onCloseAutoFocus"
          >
            <Menu
              :groups="normalizeMenuOptions(menu.options)"
              :close="closeMenu"
              :primitives="primitives"
            />
          </MenubarContent>
        </MenubarPortal>
      </MenubarMenu>
    </MenubarRoot>
  </nav>
</template>

<script setup lang="ts">
import { Button, usePortalTarget, type DropdownOptions } from 'frappe-ui'
import {
  MenubarContent,
  MenubarItem,
  MenubarLabel,
  MenubarMenu,
  MenubarPortal,
  MenubarRoot,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger,
} from 'reka-ui'
import { computed, h, mergeProps, ref, type FunctionalComponent } from 'vue'

import { translate as __ } from '@/platform/translation'

import Menu from '../../../../../../node_modules/frappe-ui/src/components/Menu/Menu.vue'
import {
  menuClasses,
  normalizeMenuOptions,
} from '../../../../../../node_modules/frappe-ui/src/components/Menu/utils'

export type SheetMenu = { key: string; label: string; icon?: string; options: DropdownOptions }

const props = defineProps<{
  menus: SheetMenu[]
  openComments?: (() => void) | null
}>()
const emit = defineEmits<{
  itemRan: []
}>()

const commentGroup = computed(() => ({
  group: 'Comment',
  hideLabel: true,
  options: [{ label: __('Comment'), icon: 'lucide-messages-square', onClick: props.openComments! }],
}))

const shown = computed<SheetMenu[]>(() => {
  if (!props.openComments) return props.menus
  if (!props.menus.some((m) => m.key === 'insert')) {
    const at = props.menus.findIndex((m) => m.key === 'view') + 1
    const menus = [...props.menus]
    menus.splice(at, 0, { key: 'insert', label: __('Insert'), options: [commentGroup.value] })
    return menus
  }
  return props.menus.map((m) =>
    m.key === 'insert' ? { ...m, options: [...m.options, commentGroup.value] } : m,
  )
})

const folded = computed<DropdownOptions>(() =>
  shown.value.map((m) => ({ label: m.label, submenu: m.options })),
)

const openMenu = ref('')
const closeMenu = () => {
  openMenu.value = ''
}

const bars = computed(() => [
  { class: 'sn-menubar-wide', menus: shown.value },
  {
    class: 'sn-menubar-narrow',
    menus: [{ key: 'menu', label: __('Menu'), icon: 'lucide-menu', options: folded.value }],
  },
])

const portalTarget = usePortalTarget()

const WINDOW_MARGIN = 8

const SubContent: FunctionalComponent = (_, { attrs, slots }) =>
  h(
    MenubarSubContent,
    { ...attrs, 'side-offset': 8, alignOffset: -6, collisionPadding: WINDOW_MARGIN },
    slots,
  )

const nav = ref<HTMLElement | null>(null)
let itemRan = false
let restoreFocus: (() => void) | null = null

function isFolded() {
  const wide = nav.value?.querySelector<HTMLElement>('.sn-menubar-wide')
  return !!wide && getComputedStyle(wide).display === 'none'
}

function focusBack(el: Element | null) {
  if (!(el instanceof HTMLElement) || el === document.body) return null
  return () => el.isConnected && el.focus({ preventScroll: true })
}

function openByKey(key: string, restore?: () => void): boolean {
  if (!shown.value.some((m) => m.key === key)) return false
  restoreFocus = restore ?? focusBack(document.activeElement)
  openMenu.value = isFolded() ? 'menu' : key
  return true
}

defineExpose({ openByKey })

const Item: FunctionalComponent = (_, { attrs, slots }) =>
  h(
    MenubarItem,
    mergeProps(attrs, {
      onSelect: () => {
        itemRan = true
      },
    }),
    slots,
  )
function onCloseAutoFocus(event: Event) {
  if (openMenu.value) return
  const restore = restoreFocus
  restoreFocus = null
  if (!itemRan) {
    if (!restore) return
    event.preventDefault()
    setTimeout(() => {
      const focused = document.activeElement
      if (focused instanceof HTMLElement && nav.value?.contains(focused)) focused.blur()
      restore()
    })
    return
  }
  itemRan = false
  const opened = document.activeElement
  const menu = event.target instanceof Node ? event.target : null
  const itemMovedFocus =
    opened instanceof HTMLElement &&
    opened !== document.body &&
    !nav.value?.contains(opened) &&
    !menu?.contains(opened)
  setTimeout(() => {
    if (itemMovedFocus && opened.isConnected) {
      opened.focus({ preventScroll: true })
      return
    }
    const focused = document.activeElement
    if (focused instanceof HTMLElement && nav.value?.contains(focused)) focused.blur()
    emit('itemRan')
  })
}

const primitives = {
  Item,
  Label: MenubarLabel,
  Portal: MenubarPortal,
  Sub: MenubarSub,
  SubContent,
  SubTrigger: MenubarSubTrigger,
}
</script>

<style scoped>
.sn-menubar {
  flex-shrink: 0;
}
.sn-menubar-wide,
.sn-menubar-narrow {
  display: flex;
  align-items: center;
}
.sn-menubar-trigger {
  padding-inline: 6px;
}
.sn-menubar-wide .sn-menubar-trigger {
  @apply text-sm;
  padding-inline: 8px;
  font-weight: 400;
  color: var(--ink-gray-8);
}
.sn-menubar-narrow {
  display: none;
}
@container sn-pill (max-width: 559.98px) {
  .sn-menubar-wide {
    display: none;
  }
  .sn-menubar-narrow {
    display: flex;
  }
}
@container sn-pill (max-width: 399.98px) {
  .sn-menubar-narrow :deep(.sn-menubar-trigger .truncate) {
    display: none;
  }
}
</style>
