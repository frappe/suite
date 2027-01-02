<template>
  <div class="flex flex-col gap-4 py-4" :class="{ 'cursor-not-allowed': sectionInert }">
    <div class="flex cursor-pointer items-center justify-between" @click="toggleContent">
      <span :class="labelClasses">{{ label }}</span>
      <span
        class="lucide-chevron-down size-4 text-ink-gray-7 transition-transform duration-200"
        :class="{ '-rotate-90': !showContent }"
        aria-hidden="true"
      />
    </div>

    <div
      v-if="showContent"
      class="flex flex-col gap-3"
      :inert="sectionInert"
      :class="{ '[&_*]:text-ink-gray-5': sectionInert }"
    >
      <slot />
    </div>
  </div>
</template>

<script setup lang="ts">
import { inject, ref } from 'vue'

const sectionInert = inject<boolean>('sectionInert', false)

const props = withDefaults(
  defineProps<{
    label?: string
    initialState?: boolean
  }>(),
  {
    initialState: true,
  },
)

const showContent = ref(props.initialState)

const toggleContent = () => {
  showContent.value = !showContent.value
}

const labelClasses = 'select-none align-middle font-text text-base font-medium text-ink-gray-7'
</script>
