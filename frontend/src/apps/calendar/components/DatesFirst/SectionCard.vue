<template>
  <section class="rounded-7 border border-outline-gray-2">
    <button
      v-if="collapsible"
      type="button"
      class="flex h-10 w-full items-center gap-3 rounded-7 border-b px-3.5 text-left transition-colors hover:bg-surface-gray-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-3"
      :class="open ? 'rounded-b-none' : 'border-transparent'"
      :aria-expanded="open"
      @click="open = !open"
    >
      <span
        v-if="!open && $slots['closed-icon']"
        class="flex size-4 shrink-0 items-center justify-center"
      >
        <slot name="closed-icon" />
      </span>
      <span v-else :class="[icon, 'size-4 shrink-0 text-ink-gray-5']" aria-hidden="true" />
      <h3
        class="min-w-0 flex-1 truncate text-base font-medium text-ink-gray-8"
        :class="!open && 'sr-only'"
      >
        {{ title }}
      </h3>
      <span v-if="!open" class="flex min-w-0 flex-1 text-base text-ink-gray-7">
        <slot name="summary">
          <span class="truncate">{{ summary }}</span>
        </slot>
      </span>
      <span
        class="lucide-chevron-down size-4 shrink-0 text-ink-gray-5 transition-transform"
        :class="open && 'rotate-180'"
        aria-hidden="true"
      />
    </button>
    <!-- A card with nothing under its heading is the heading alone, with no line under it. -->
    <div v-else class="flex h-10 items-center gap-3 border-b px-3.5 last:border-b-0">
      <span :class="[icon, 'size-4 shrink-0 text-ink-gray-5']" aria-hidden="true" />
      <h3 class="min-w-0 flex-1 truncate text-base font-medium text-ink-gray-8">{{ title }}</h3>
      <slot name="actions" />
    </div>
    <slot v-if="!collapsible || open" />
  </section>
</template>

<script setup lang="ts">
// collapsible: the header opens and closes the card; closed, the summary (or #summary) takes
// the title's place and #closed-icon, if given, the icon's.
defineProps<{ icon: string; title: string; collapsible?: boolean; summary?: string }>()
const open = defineModel<boolean>('open', { default: true })
</script>
