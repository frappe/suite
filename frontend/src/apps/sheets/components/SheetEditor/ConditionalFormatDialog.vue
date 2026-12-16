<template>
  <Dialog v-model:open="cfDialog.open" :title="__('Conditional formatting')" size="sm">
    <template #default>
      <DialogDescription class="sr-only">{{
        __('Add or edit rules that change how the selected cells look.')
      }}</DialogDescription>
      <div class="sn-form-stack">
        <div v-if="cfRulesForSheet.length" class="sn-cf-rule-list">
          <div class="sn-cf-rule-list-title">{{ __('Rules on this sheet') }}</div>
          <div
            v-for="r in cfRulesForSheet"
            :key="r.id"
            class="sn-cf-rule-row"
            :class="{ 'sn-cf-rule-row--active': cfDialog.editId === r.id }"
          >
            <button type="button" class="sn-cf-rule-pick" @click="openRule(r.id)">
              {{ cfRuleLabel(r) }}
            </button>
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
          <div class="sn-cf-fmt">
            <ColorPicker
              v-model="cfDialog.fmtColor"
              allow-default
              default-label="Automatic"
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
                  <FeatherIcon name="type" class="sn-swatch-glyph" />
                  <span
                    class="sn-swatch-underline"
                    :style="{ background: cfDialog.fmtColor || '#171717' }"
                  ></span>
                </button>
              </template>
            </ColorPicker>
            <ColorPicker
              v-model="cfDialog.fmtBg"
              allow-default
              default-label="No fill"
              :default-text="__('None')"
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
                  <FeatherIcon name="droplet" class="sn-swatch-glyph" />
                  <span
                    class="sn-swatch-underline sn-swatch-fill"
                    :style="{ background: cfDialog.fmtBg || '#ffffff' }"
                  ></span>
                </button>
              </template>
            </ColorPicker>
            <span class="sn-cf-fmt-label">{{ __('Apply to range:') }} {{ cfRangeLabel }}</span>
          </div>
        </template>

        <template v-else-if="cfDialog.kind === 'color-scale'">
          <FormControl
            v-model="cfDialog.scaleVariant"
            type="select"
            :label="__('Variant')"
            :options="CF_SCALE_VARIANT_OPTIONS"
          />
          <div class="sn-cf-scale">
            <div class="sn-cf-stop">
              <span>{{ __('Min') }}</span>
              <ColorPicker
                v-model="cfDialog.scaleMin"
                :title="__('Min colour')"
                :fallback="cfDialog.scaleMin"
              />
            </div>
            <div v-if="cfDialog.scaleVariant === '3color'" class="sn-cf-stop">
              <span>{{ __('Mid') }}</span>
              <ColorPicker
                v-model="cfDialog.scaleMid"
                :title="__('Mid colour')"
                :fallback="cfDialog.scaleMid"
              />
            </div>
            <div class="sn-cf-stop">
              <span>{{ __('Max') }}</span>
              <ColorPicker
                v-model="cfDialog.scaleMax"
                :title="__('Max colour')"
                :fallback="cfDialog.scaleMax"
              />
            </div>
          </div>
          <div
            class="sn-cf-scale-preview"
            :style="{
              background:
                cfDialog.scaleVariant === '3color'
                  ? `linear-gradient(90deg, ${cfDialog.scaleMin}, ${cfDialog.scaleMid}, ${cfDialog.scaleMax})`
                  : `linear-gradient(90deg, ${cfDialog.scaleMin}, ${cfDialog.scaleMax})`,
            }"
          />
          <span class="sn-cf-fmt-label">{{ __('Apply to range:') }} {{ cfRangeLabel }}</span>
        </template>

        <template v-else-if="cfDialog.kind === 'data-bar'">
          <div class="sn-cf-stop">
            <span>{{ __('Bar colour') }}</span>
            <ColorPicker
              v-model="cfDialog.barColor"
              :title="__('Bar colour')"
              :fallback="cfDialog.barColor"
            />
          </div>
          <div class="sn-cf-bar-preview">
            <div v-for="t in [0.25, 0.5, 0.85]" :key="t" class="sn-cf-bar-row">
              <div
                class="sn-cf-bar-fill"
                :style="{ width: t * 100 + '%', background: cfDialog.barColor }"
              />
            </div>
          </div>
          <span class="sn-cf-fmt-label">{{ __('Apply to range:') }} {{ cfRangeLabel }}</span>
        </template>

        <template v-else-if="cfDialog.kind === 'icon-set'">
          <FormControl
            v-model="cfDialog.iconSet"
            type="select"
            :label="__('Icon set')"
            :options="CF_ICON_SET_OPTIONS"
          />
          <span class="sn-cf-fmt-label">{{ __('Apply to range:') }} {{ cfRangeLabel }}</span>
          <p class="sn-cf-hint">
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
import { Button, Dialog, FormControl } from 'frappe-ui'
import { Icon as FeatherIcon } from 'frappe-ui/experimental'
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
  @apply rounded-3;
  position: relative;
  height: 28px;
  width: 28px;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  border: 1px solid transparent;
  gap: 1px;
  transition: background-color 0.12s;
  background: transparent;
  padding: 0;
}
.sn-swatch-btn:hover,
.sn-swatch-btn.is-open {
  background: var(--surface-gray-3);
}
.sn-swatch-glyph {
  width: 14px;
  height: 14px;
  color: var(--ink-gray-8);
  pointer-events: none;
}
.sn-swatch-underline {
  @apply rounded-none;
  width: 16px;
  height: 3px;
  pointer-events: none;
}
.sn-swatch-fill {
  border: 1px solid var(--outline-gray-2);
}

.sn-form-stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.sn-cf-fmt {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 12px;
}
.sn-cf-fmt-label {
  @apply text-xs;
  color: var(--ink-gray-6);
  flex: 1;
}
.sn-cf-hint {
  @apply text-2xs;
  color: var(--ink-gray-5);
  margin: 0;
  line-height: 1.4;
}

.sn-cf-scale {
  display: flex;
  gap: 12px;
  align-items: flex-end;
}
.sn-cf-stop {
  @apply text-2xs;
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: var(--ink-gray-6);
}
.sn-cf-stop input {
  @apply rounded-3;
  width: 32px;
  height: 28px;
  padding: 0;
  border: 1px solid var(--outline-gray-2);
  cursor: pointer;
}
.sn-cf-scale-preview {
  @apply rounded-1;
  height: 18px;
  width: 100%;
  border: 1px solid var(--outline-gray-2);
}

.sn-cf-bar-preview {
  @apply rounded-3;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px;
  background: var(--surface-gray-1);
  border: 1px solid var(--outline-gray-2);
}
.sn-cf-bar-row {
  @apply rounded-1;
  height: 14px;
  background: var(--surface-base);
  overflow: hidden;
}
.sn-cf-bar-fill {
  height: 100%;
  opacity: 0.55;
}

.sn-cf-rule-list {
  @apply rounded-3;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px;
  background: var(--surface-gray-1);
  border: 1px solid var(--outline-gray-2);
}
.sn-cf-rule-list-title {
  @apply text-2xs;
  font-weight: 500;
  color: var(--ink-gray-6);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 2px 4px 4px;
}
.sn-cf-rule-row {
  display: flex;
  align-items: center;
  gap: 4px;
}
.sn-cf-rule-pick {
  @apply text-xs rounded-2;
  flex: 1;
  text-align: left;
  color: var(--ink-gray-8);
  background: var(--surface-base);
  border: 1px solid var(--outline-gray-2);
  padding: 6px 8px;
  cursor: pointer;
}
.sn-cf-rule-pick:hover {
  background: var(--surface-gray-2);
}
.sn-cf-rule-row--active .sn-cf-rule-pick {
  border-color: var(--ink-gray-9);
}
</style>
