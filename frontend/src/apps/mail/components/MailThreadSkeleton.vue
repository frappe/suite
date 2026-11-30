<template>
  <div class="min-h-full animate-pulse" role="status" :aria-label="__('Loading conversation')">
    <div class="sm:px-5 sm:pt-5">
      <div class="flex h-7 items-center box-content max-sm:px-4 max-sm:pb-2 max-sm:pt-1 sm:pb-2">
        <div class="bg-surface-gray-3 h-4 w-3/5 rounded-4" />
      </div>

      <div class="max-sm:mt-2 max-sm:px-4 max-sm:pb-4 max-sm:pt-1 sm:mt-2">
        <div class="flex items-start space-x-3 pb-6 max-sm:pb-4">
          <div class="bg-surface-gray-3 size-10 shrink-0 rounded-full max-sm:mt-1 max-sm:size-9" />
          <div class="min-w-0 flex-1">
            <div class="flex h-6 items-center space-x-1.5">
              <div class="bg-surface-gray-3 h-3.5 w-28 rounded-4" />
              <div class="bg-surface-gray-3 h-3 w-44 rounded-4 max-sm:hidden" />
            </div>
            <div class="flex h-4 items-center max-sm:h-5">
              <div class="bg-surface-gray-3 h-3 w-36 rounded-4" />
            </div>
            <div class="mt-1 flex h-5 items-center">
              <div class="bg-surface-gray-3 h-3 w-24 rounded-4" />
            </div>
          </div>
        </div>

        <div class="space-y-3">
          <div
            v-for="(width, i) in lineWidths"
            :key="i"
            class="bg-surface-gray-3 h-2.5 rounded-4"
            :style="{ width }"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
const lineWidths = ['90%', '75%', '82%', '60%', '88%', '45%']
</script>
