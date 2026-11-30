<template>
  <Badge :label="__('Draft')" theme="red" variant="ghost" />
</template>

<script setup lang="ts">
import { Badge } from 'frappe-ui'

import { translate as __ } from '@/platform/translation'
</script>
