<script setup lang="ts">
import { NodeViewContent, NodeViewWrapper } from '@tiptap/vue-3'
import { onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps<{
  node: { attrs: { id: string; label?: string } }
  editor: {
    storage: { tab: { activeTabId: string } }
    view: { dom: HTMLElement }
  }
}>()

const isActive = ref(props.editor.storage.tab.activeTabId === props.node.attrs.id)

onMounted(() => {
  isActive.value = props.editor.storage.tab.activeTabId === props.node.attrs.id

  const handleTabChange = (e: Event) => {
    if (
      e instanceof CustomEvent &&
      e.detail &&
      typeof e.detail === 'object' &&
      'tabId' in e.detail &&
      typeof e.detail.tabId === 'string'
    )
      isActive.value = e.detail.tabId === props.node.attrs.id
  }

  props.editor.view.dom.addEventListener('tab-changed', handleTabChange)
  onBeforeUnmount(() => {
    props.editor.view.dom.removeEventListener('tab-changed', handleTabChange)
  })
})
</script>

<template>
  <node-view-wrapper
    as="div"
    :data-tab-id="node.attrs.id"
    :data-tab-label="node.attrs.label"
    :style="{ display: isActive ? 'block' : 'none' }"
  >
    <node-view-content />
  </node-view-wrapper>
</template>
