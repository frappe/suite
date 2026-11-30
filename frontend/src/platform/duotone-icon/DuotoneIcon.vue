<template>
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <slot />
  </svg>
</template>

<style scoped>
svg :deep([data-tone='tint']) {
  fill: currentColor;
  fill-opacity: 0.1;
}
svg :deep([data-tone='accent']) {
  fill: currentColor;
  fill-opacity: 0.5;
  stroke: none;
}
</style>
