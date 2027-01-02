<template>
  <Dialog v-model:open="show" :title="__('AI Assist')" size="md">
    <template #default>
      <DialogDescription class="sr-only">{{
        __('Turn AI Assist on or off and set its API key and model.')
      }}</DialogDescription>
      <div class="flex flex-col gap-4">
        <ErrorMessage :message="errorMessage" />

        <div v-if="loading" class="flex justify-center p-6"><Spinner size="sm" /></div>

        <template v-else>
          <p class="text-p-base text-ink-gray-7">
            {{
              __(
                'Lets people describe what they want in plain words and have it applied to the grid. The API key is stored encrypted on the server and is never sent back to the browser.',
              )
            }}
          </p>

          <Switch
            v-model="enabled"
            :label="__('Enable AI Assist')"
            :description="__('Show the “Ask” entry point for everyone on this site.')"
          />

          <Divider />

          <FormControl
            type="password"
            :label="__('Anthropic API key')"
            :model-value="apiKey"
            :placeholder="
              keyIsSet ? __('•••••••••• key on file — leave blank to keep') : API_KEY_PREFIX
            "
            :description="keyIsSet ? __('A key is currently configured.') : undefined"
            autocomplete="off"
            @update:model-value="apiKey = $event"
          />

          <FormControl
            type="text"
            :label="__('Model')"
            :model-value="model"
            :placeholder="DEFAULT_MODEL"
            @update:model-value="model = $event"
          >
            <template #description>
              {{ __('Tip: set this to') }} <code>{{ DEMO_MODEL }}</code>
              {{
                __(
                  'for a keyless local demo — sums, averages, counts, min/max/median, running totals, % of total, and text transforms (uppercase, trim, first/last name, email domain) over a selection. No API key, no spend.',
                )
              }}
            </template>
          </FormControl>
        </template>
      </div>
    </template>

    <template #actions>
      <div class="flex flex-row-reverse gap-2">
        <Button
          variant="solid"
          size="sm"
          :label="__('Save')"
          :loading="saving"
          :disabled="loading || saving"
          @click="save"
        />
        <Button variant="outline" size="sm" :label="__('Cancel')" @click="show = false" />
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog, Divider, ErrorMessage, FormControl, Spinner, Switch } from 'frappe-ui'
import { DialogDescription } from 'reka-ui'
import { computed, ref, watch } from 'vue'

import { api, client } from '@/api'
import type { SaveAiSettingsOutput } from '@/apps/sheets/client/generated'

const DEFAULT_MODEL = 'claude-opus-4-8'
const DEMO_MODEL = 'mock'
const API_KEY_PREFIX = 'sk-ant-...'

const props = withDefaults(defineProps<{ modelValue?: boolean }>(), { modelValue: false })
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  saved: [settings: SaveAiSettingsOutput]
}>()

const show = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
})

const loading = ref(false)
const saving = ref(false)
const enabled = ref(false)
const model = ref(DEFAULT_MODEL)
const apiKey = ref('')
const keyIsSet = ref(false)

const errorMessage = ref('')
function _flashError(err: unknown) {
  const msg =
    err && typeof err === 'object' && 'message' in err && err.message
      ? String(err.message)
      : 'Something went wrong'
  errorMessage.value = msg
  setTimeout(() => {
    if (errorMessage.value === msg) errorMessage.value = ''
  }, 5000)
}

watch(show, async (open) => {
  if (!open) return
  errorMessage.value = ''
  apiKey.value = ''
  loading.value = true
  try {
    const s = await client.query(api.sheets.assistant.settings)
    enabled.value = !!s.enabled
    model.value = s.model || DEFAULT_MODEL
    keyIsSet.value = !!s.keyIsSet
  } catch (err) {
    _flashError(err)
  } finally {
    loading.value = false
  }
})

async function save() {
  saving.value = true
  try {
    const s = await client.mutation(api.sheets.assistant.updateSettings, {
      api_key: apiKey.value,
      enabled: enabled.value ? 1 : 0,
      model: model.value || '',
    })
    keyIsSet.value = !!s.keyIsSet
    emit('saved', s)
    show.value = false
  } catch (err) {
    _flashError(err)
  } finally {
    saving.value = false
  }
}
</script>
