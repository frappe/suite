<template>
  <div class="relative grid flex-1 min-h-0 grid-rows-[minmax(0,1fr)_auto] overflow-hidden">
    <div
      class="grid flex-1 min-h-0 transition-[grid-template-columns] duration-300 ease-out relative"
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
        enter-active-class="transition-opacity duration-300 ease-out"
        enter-from-class="opacity-0"
        enter-to-class="opacity-100"
        leave-active-class="transition-opacity duration-300 ease-in"
        leave-from-class="opacity-100"
        leave-to-class="opacity-0"
      >
        <div
          v-if="panelOpen"
          class="h-full overflow-hidden z-50 md:z-auto bg-surface-base/50 backdrop-blur-sm md:bg-transparent"
          :class="isMobile ? 'absolute inset-0 w-full md:relative' : 'relative md:relative'"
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
