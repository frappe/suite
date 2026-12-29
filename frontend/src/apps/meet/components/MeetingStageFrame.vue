<template>
  <div class="relative grid flex-1 min-h-0 grid-rows-[minmax(0,1fr)_auto] overflow-hidden">
    <div
      class="grid flex-1 min-h-0 relative"
      :style="{
        '--panel-width': panelWidth,
        gridTemplateColumns: 'minmax(0, 1fr) var(--panel-width)',
      }"
    >
      <div class="flex flex-col min-h-0 relative">
        <div class="p-2.5 flex flex-col flex-1 min-h-0 text-white relative">
          <slot />
        </div>
      </div>
      <Transition
        enter-active-class="transition duration-300 ease-out motion-reduce:transition-none"
        enter-from-class="opacity-0 translate-x-8"
        enter-to-class="opacity-100 translate-x-0"
        leave-active-class="transition duration-200 ease-out pointer-events-none motion-reduce:transition-none"
        leave-from-class="opacity-100 translate-x-0"
        leave-to-class="opacity-0 translate-x-8"
      >
        <div
          v-if="panelOpen"
          class="absolute inset-y-0 right-0 z-50 overflow-hidden"
          :class="isMobile ? 'bg-surface-base/50 backdrop-blur-sm' : ''"
          :style="{ width: isMobile ? '100%' : '24rem' }"
        >
          <slot name="panel" />
        </div>
      </Transition>
    </div>
    <div class="pointer-events-none min-h-0">
      <slot name="toolbar" />
    </div>
  </div>
</template>

<script setup lang="ts">
defineProps<{ panelWidth: string; panelOpen: boolean; isMobile: boolean }>()
</script>
