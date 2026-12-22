<template>
  <Dialog v-model:open="cfDialog.open" :title="__('Conditional formatting')" size="sm">
    <template #default>
      <DialogDescription class="sr-only">{{
        __('Add or edit rules that change how the selected cells look.')
      }}</DialogDescription>
      <div class="flex flex-col gap-4">
        <div
          v-if="cfRulesForSheet.length"
          class="flex flex-col gap-1 rounded-3 border border-outline-gray-2 bg-surface-gray-1 p-2"
        >
          <FormLabel :label="__('Rules on this sheet')" class="px-1 pb-1" />
          <div
            v-for="r in cfRulesForSheet"
            :key="r.id"
            class="sn-cf-rule-row flex items-center gap-1"
            :class="{ 'sn-cf-rule-row--active': cfDialog.editId === r.id }"
          >
            <Button
              variant="outline"
              class="sn-cf-rule-pick min-w-0 flex-1 !justify-start"
              :label="cfRuleLabel(r)"
              @click="openRule(r.id)"
            />
            <Button
              :aria-label="__('Delete rule')"
              variant="ghost"
              size="sm"
              icon="lucide-x"
              theme="red"
              :tooltip="__('Delete rule')"
              @click="deleteCfRuleById(r.id)"
            />
          </div>
        </div>

        <FormControl
          v-model="cfDialog.kind"
          type="select"
          :label="__('Rule type')"
          :options="CF_KIND_OPTIONS"
        />

        <template v-if="cfDialog.kind === 'classic'">
          <FormControl
            v-model="cfDialog.condType"
            type="select"
            :label="__('Condition')"
            :options="CF_COND_OPTIONS"
          />
          <FormControl
            v-if="!['empty', 'notempty'].includes(cfDialog.condType)"
            v-model="cfDialog.condValue"
            :label="__('Value')"
            :placeholder="__('e.g. 0')"
          />
          <FormControl
            v-if="cfDialog.condType === 'between'"
            v-model="cfDialog.condValue2"
            :label="__('And')"
            :placeholder="__('e.g. 100')"
          />
          <div class="flex items-center gap-3">
            <ColorPicker
              v-model="cfDialog.fmtColor"
              allow-default
              :default-label="__('Default text color')"
              :title="__('Text colour')"
              fallback="#171717"
            >
              <template #trigger="{ toggle, open }">
                <button
                  type="button"
                  class="sn-swatch-btn"
                  :class="{ 'is-open': open }"
                  :title="__('Text colour')"
                  @click="toggle()"
                >
                  <span class="lucide-type sn-swatch-glyph" aria-hidden="true" />
                  <span
                    class="sn-swatch-underline"
                    :style="{ background: cfDialog.fmtColor || 'var(--ink-gray-7)' }"
                  ></span>
                </button>
              </template>
            </ColorPicker>
            <ColorPicker
              v-model="cfDialog.fmtBg"
              allow-default
              :default-label="__('Default fill')"
              :title="__('Fill colour')"
              fallback="#ffffff"
            >
              <template #trigger="{ toggle, open }">
                <button
                  type="button"
                  class="sn-swatch-btn"
                  :class="{ 'is-open': open }"
                  :title="__('Fill colour')"
                  @click="toggle()"
                >
                  <span class="lucide-droplet sn-swatch-glyph" aria-hidden="true" />
                  <span
                    class="sn-swatch-underline sn-swatch-fill"
                    :style="{ background: cfDialog.fmtBg || 'var(--surface-base)' }"
                  ></span>
                </button>
              </template>
            </ColorPicker>
            <span class="flex-1 text-p-sm text-ink-gray-6"
              >{{ __('Apply to range:') }} {{ cfRangeLabel }}</span
            >
          </div>
        </template>

        <template v-else-if="cfDialog.kind === 'color-scale'">
          <FormControl
            v-model="cfDialog.scaleVariant"
            type="select"
            :label="__('Variant')"
            :options="CF_SCALE_VARIANT_OPTIONS"
          />
          <div class="flex items-end gap-3">
            <div class="flex flex-col gap-1.5">
              <FormLabel :label="__('Min')" />
              <ColorPicker
                v-model="cfDialog.scaleMin"
                :title="__('Min colour')"
                :fallback="cfDialog.scaleMin"
              />
            </div>
            <div v-if="cfDialog.scaleVariant === '3color'" class="flex flex-col gap-1.5">
              <FormLabel :label="__('Mid')" />
              <ColorPicker
                v-model="cfDialog.scaleMid"
                :title="__('Mid colour')"
                :fallback="cfDialog.scaleMid"
              />
            </div>
            <div class="flex flex-col gap-1.5">
              <FormLabel :label="__('Max')" />
              <ColorPicker
                v-model="cfDialog.scaleMax"
                :title="__('Max colour')"
                :fallback="cfDialog.scaleMax"
              />
            </div>
          </div>
          <div
            class="h-4.5 w-full rounded-1 border border-outline-gray-2"
            :style="{
              background:
                cfDialog.scaleVariant === '3color'
                  ? `linear-gradient(90deg, ${cfDialog.scaleMin}, ${cfDialog.scaleMid}, ${cfDialog.scaleMax})`
                  : `linear-gradient(90deg, ${cfDialog.scaleMin}, ${cfDialog.scaleMax})`,
            }"
          />
          <span class="text-p-sm text-ink-gray-6"
            >{{ __('Apply to range:') }} {{ cfRangeLabel }}</span
          >
        </template>

        <template v-else-if="cfDialog.kind === 'data-bar'">
          <div class="flex flex-col gap-1.5">
            <FormLabel :label="__('Bar colour')" />
            <ColorPicker
              v-model="cfDialog.barColor"
              :title="__('Bar colour')"
              :fallback="cfDialog.barColor"
            />
          </div>
          <div
            class="flex flex-col gap-1 rounded-3 border border-outline-gray-2 bg-surface-gray-1 p-1.5"
          >
            <div
              v-for="t in [0.25, 0.5, 0.85]"
              :key="t"
              class="h-3.5 overflow-hidden rounded-1 bg-surface-base"
            >
              <div
                class="h-full opacity-[0.55]"
                :style="{ width: t * 100 + '%', background: cfDialog.barColor }"
              />
            </div>
          </div>
          <span class="text-p-sm text-ink-gray-6"
            >{{ __('Apply to range:') }} {{ cfRangeLabel }}</span
          >
        </template>

        <template v-else-if="cfDialog.kind === 'icon-set'">
          <FormControl
            v-model="cfDialog.iconSet"
            type="select"
            :label="__('Icon set')"
            :options="CF_ICON_SET_OPTIONS"
          />
          <span class="text-p-sm text-ink-gray-6"
            >{{ __('Apply to range:') }} {{ cfRangeLabel }}</span
          >
          <p class="text-p-sm text-ink-gray-6">
            {{ __('Values are split into three equal buckets across the range.') }}
          </p>
        </template>
      </div>
    </template>
    <template #actions>
      <div class="flex flex-row-reverse gap-2">
        <Button variant="solid" @click="saveCfRule">{{ __('Apply') }}</Button>
        <Button v-if="cfDialog.editId !== null" theme="red" @click="deleteCfRule">{{
          __('Delete')
        }}</Button>
        <Button @click="cfDialog.open = false">{{ __('Cancel') }}</Button>
      </div>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { Button, Dialog, FormControl, FormLabel } from 'frappe-ui'
import { DialogDescription } from 'reka-ui'
import { computed, reactive } from 'vue'

import { colLabel } from '../../utils/cells.js'
import ColorPicker from './ColorPicker.vue'

interface CfRange {
  r0: number
  c0: number
  r1: number
  c1: number
}

interface CfRule {
  id: number
  range: CfRange
  kind?: string
  condition?: { type?: string; value?: string; value2?: string }
  format?: { color?: string; backgroundColor?: string }
  scale?: { variant?: string; minColor?: string; midColor?: string; maxColor?: string }
  bar?: { color?: string }
  icons?: { set?: string }
}

interface CondFormatEngine {
  getRules(sheet: string): CfRule[]
  addRule(rule: Omit<CfRule, 'id'>, sheet: string): unknown
  updateRule(id: number, rule: Omit<CfRule, 'id'>, sheet: string): unknown
  removeRule(id: number, sheet: string): unknown
}

const props = withDefaults(
  defineProps<{
    condFormat: CondFormatEngine
    currentSheet?: string
    renderVersion?: number
  }>(),
  { currentSheet: '', renderVersion: 0 },
)
const emit = defineEmits<{ 'before-change': []; changed: [] }>()

const cfDialog = reactive({
  open: false,
  // SAFETY: The empty default is a member of the numeric-id-or-null state; widening it lets subsequent typed edits select a rule id.
  editId: null as number | null,
  range: {
    r0: 0,
    c0: 0,
    r1: 0,
    c1: 0,
  },
  kind: 'classic',
  condType: 'gt',
  condValue: '',
  condValue2: '',
  fmtColor: '',
  fmtBg: '',
  scaleVariant: '2color',
  scaleMin: '#FFFFFF',
  scaleMid: '#FFEB3B',
  scaleMax: '#0E7490',
  barColor: '#0E7490',
  iconSet: 'arrows3',
})

const CF_COND_OPTIONS = [
  {
    label: 'Greater than',
    value: 'gt',
  },
  {
    label: 'Less than',
    value: 'lt',
  },
  {
    label: 'Greater or equal',
    value: 'gte',
  },
  {
    label: 'Less or equal',
    value: 'lte',
  },
  {
    label: 'Equal to',
    value: 'eq',
  },
  {
    label: 'Not equal to',
    value: 'neq',
  },
  {
    label: 'Between',
    value: 'between',
  },
  {
    label: 'Contains',
    value: 'contains',
  },
  {
    label: 'Does not contain',
    value: 'notcontains',
  },
  {
    label: 'Is empty',
    value: 'empty',
  },
  {
    label: 'Is not empty',
    value: 'notempty',
  },
]
const CF_KIND_OPTIONS = [
  {
    label: 'Single colour rule',
    value: 'classic',
  },
  {
    label: 'Colour scale',
    value: 'color-scale',
  },
  {
    label: 'Data bars',
    value: 'data-bar',
  },
  {
    label: 'Icon set',
    value: 'icon-set',
  },
]
const CF_SCALE_VARIANT_OPTIONS = [
  {
    label: '2-colour (low → high)',
    value: '2color',
  },
  {
    label: '3-colour (low → mid → high)',
    value: '3color',
  },
]
const CF_ICON_SET_OPTIONS = [
  {
    label: 'Arrows (red/grey/green)',
    value: 'arrows3',
  },
  {
    label: 'Traffic lights',
    value: 'traffic3',
  },
  {
    label: 'Circles (empty → full)',
    value: 'circles3',
  },
]
const cfRangeLabel = computed(() => {
  const { r0, c0, r1, c1 } = cfDialog.range
  return `${colLabel(c0)}${r0 + 1}:${colLabel(c1)}${r1 + 1}`
})

function _coerceHex(v: unknown): string {
  if (typeof v !== 'string') return ''
  return /^#[0-9a-fA-F]{6}$/.test(v) ? v : ''
}
function openRule(existingId: number | null, selection: CfRange | null = cfDialog.range) {
  const sel = selection || {
    r0: 0,
    c0: 0,
    r1: 0,
    c1: 0,
  }
  cfDialog.range = {
    ...sel,
  }
  cfDialog.editId = existingId
  cfDialog.kind = 'classic'
  cfDialog.condType = 'gt'
  cfDialog.condValue = ''
  cfDialog.condValue2 = ''
  cfDialog.fmtColor = ''
  cfDialog.fmtBg = '#FEE2E2'
  cfDialog.scaleVariant = '2color'
  cfDialog.scaleMin = '#FFFFFF'
  cfDialog.scaleMid = '#FFEB3B'
  cfDialog.scaleMax = '#0E7490'
  cfDialog.barColor = '#0E7490'
  cfDialog.iconSet = 'arrows3'

  if (existingId !== null) {
    const existing = props.condFormat.getRules(props.currentSheet).find((r) => r.id === existingId)
    if (existing) {
      cfDialog.range = {
        ...existing.range,
      }
      cfDialog.kind = existing.kind || 'classic'
      if (existing.kind === 'color-scale') {
        cfDialog.scaleVariant = existing.scale?.variant || '2color'
        cfDialog.scaleMin = existing.scale?.minColor || cfDialog.scaleMin
        cfDialog.scaleMid = existing.scale?.midColor || cfDialog.scaleMid
        cfDialog.scaleMax = existing.scale?.maxColor || cfDialog.scaleMax
      } else if (existing.kind === 'data-bar') {
        cfDialog.barColor = existing.bar?.color || cfDialog.barColor
      } else if (existing.kind === 'icon-set') {
        cfDialog.iconSet = existing.icons?.set || cfDialog.iconSet
      } else {
        cfDialog.condType = existing.condition?.type || 'gt'
        cfDialog.condValue = existing.condition?.value ?? ''
        cfDialog.condValue2 = existing.condition?.value2 ?? ''
        cfDialog.fmtColor = _coerceHex(existing.format?.color) || ''
        cfDialog.fmtBg = _coerceHex(existing.format?.backgroundColor) || cfDialog.fmtBg
      }
    }
  }
  cfDialog.open = true
}
defineExpose({ open: openRule })

function _buildCfRule() {
  const range = {
    ...cfDialog.range,
  }
  if (cfDialog.kind === 'color-scale') {
    const scale =
      cfDialog.scaleVariant === '3color'
        ? {
            variant: '3color',
            minColor: cfDialog.scaleMin,
            midColor: cfDialog.scaleMid,
            maxColor: cfDialog.scaleMax,
            midPercent: 0.5,
          }
        : {
            variant: '2color',
            minColor: cfDialog.scaleMin,
            maxColor: cfDialog.scaleMax,
          }
    return {
      range,
      kind: 'color-scale',
      scale,
    }
  }
  if (cfDialog.kind === 'data-bar') {
    return {
      range,
      kind: 'data-bar',
      bar: {
        color: cfDialog.barColor,
      },
    }
  }
  if (cfDialog.kind === 'icon-set') {
    return {
      range,
      kind: 'icon-set',
      icons: {
        set: cfDialog.iconSet,
        thresholds: [0.33, 0.66],
      },
    }
  }
  const format: NonNullable<CfRule['format']> = {}
  if (cfDialog.fmtColor) format.color = cfDialog.fmtColor
  if (cfDialog.fmtBg && cfDialog.fmtBg !== '#ffffff') format.backgroundColor = cfDialog.fmtBg
  return {
    range,
    condition: { type: cfDialog.condType, value: cfDialog.condValue, value2: cfDialog.condValue2 },
    format,
  }
}
function saveCfRule() {
  const sn = props.currentSheet
  const rule = _buildCfRule()
  emit('before-change')
  if (cfDialog.editId !== null) props.condFormat.updateRule(cfDialog.editId, rule, sn)
  else props.condFormat.addRule(rule, sn)
  cfDialog.open = false
  emit('changed')
}
function deleteCfRule() {
  if (cfDialog.editId === null) return
  emit('before-change')
  props.condFormat.removeRule(cfDialog.editId, props.currentSheet)
  cfDialog.open = false
  emit('changed')
}

function deleteCfRuleById(id: number) {
  emit('before-change')
  props.condFormat.removeRule(id, props.currentSheet)
  emit('changed')
}

function cfRuleLabel(rule: CfRule): string {
  const r = rule.range
  const range = `${colLabel(r.c0)}${r.r0 + 1}:${colLabel(r.c1)}${r.r1 + 1}`
  if (rule.kind === 'color-scale') return `${range} · Colour scale`
  if (rule.kind === 'data-bar') return `${range} · Data bars`
  if (rule.kind === 'icon-set') return `${range} · Icon set`
  const t = rule.condition?.type
  const v = rule.condition?.value
  const summary =
    t === 'between'
      ? `between ${v} and ${rule.condition?.value2}`
      : t === 'empty' || t === 'notempty'
        ? t
        : `${t} ${v}`
  return `${range} · ${summary}`
}

const cfRulesForSheet = computed(() => {
  void props.renderVersion
  return props.condFormat.getRules(props.currentSheet)
})
</script>

<style scoped>
.sn-swatch-btn {
  @apply relative inline-flex size-7 cursor-pointer flex-col items-center justify-center gap-px rounded-3 border border-transparent bg-transparent p-0 transition-colors;
}
.sn-swatch-btn:hover,
.sn-swatch-btn.is-open {
  @apply bg-surface-gray-3;
}
.sn-swatch-glyph {
  @apply pointer-events-none size-3.5 text-ink-gray-8;
}
.sn-swatch-underline {
  @apply pointer-events-none w-4 rounded-none;
  height: 3px;
}
.sn-swatch-fill {
  @apply border border-outline-gray-2;
}

.sn-cf-rule-row--active .sn-cf-rule-pick {
  border-color: var(--ink-gray-9);
}
</style>
