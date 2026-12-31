<template>
  <Badge :label="__('On this device')" theme="gray" variant="ghost" size="sm" />
</template>

<script setup lang="ts">
import { Badge } from 'frappe-ui'

import { translate as __ } from '@/platform/translation'
</script>
