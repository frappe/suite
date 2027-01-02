import { translate as __ } from '@/platform/translation'

import { BORDER_STYLES } from '../../engine/borders.js'

export function buildAlignOptions({
  setAlign,
  setValign,
  align = /** @type {string | null} */ (null),
  valign = /** @type {string | null} */ (null),
}) {
  const item = (label, icon, value, current, set) => ({
    label,
    icon,
    selected: value === current,
    onClick: () => set(value),
  })
  return [
    {
      group: 'Horizontal',
      options: [
        item('Left', 'lucide-align-left', 'left', align, setAlign),
        item('Center', 'lucide-align-center', 'center', align, setAlign),
        item('Right', 'lucide-align-right', 'right', align, setAlign),
      ],
    },
    {
      group: 'Vertical',
      options: [
        item('Top', 'lucide-arrow-up', 'top', valign, setValign),
        item('Middle', 'lucide-minus', 'middle', valign, setValign),
        item('Bottom', 'lucide-arrow-down', 'bottom', valign, setValign),
      ],
    },
  ]
}

export const TEXT_WRAP_ICON = {
  overflow: 'lucide-corner-down-right',
  clip: 'lucide-minimize',
  wrap: 'lucide-corner-down-left',
}

export function buildTextWrapOptions({ setTextWrap, wrap = /** @type {string | null} */ (null) }) {
  const labels = { overflow: 'Overflow', clip: 'Clip', wrap: 'Wrap' }
  return Object.entries(labels).map(([mode, label]) => ({
    label,
    icon: TEXT_WRAP_ICON[mode],
    selected: mode === wrap,
    onClick: () => setTextWrap(mode),
  }))
}

export function buildNumberFormatOptions(
  groups,
  { current = /** @type {string | null} */ (null), choose, openCustom },
) {
  return [
    ...groups.map((g) => ({
      group: g.group,
      options: g.options.map((it) => ({
        label: it.label,
        selected: it.value === current,
        onClick: () => choose(it.value),
      })),
    })),
    {
      group: 'Custom',
      options: [{ label: 'Custom format…', onClick: () => openCustom() }],
    },
  ]
}

export function buildCurrencyOptions(
  picks,
  { current = /** @type {string | null} */ (null), choose },
) {
  return picks.map((c) => {
    const fmt = `currency:${c.code}:${c.code === 'JPY' ? 0 : 2}`
    return { label: c.label, selected: fmt === current, onClick: () => choose(fmt) }
  })
}

export function buildFontFamilyOptions(options, { label, own, marked, setFontFamily }) {
  const items = options.map((o) => ({
    label: o.label,
    selected: marked && o.label === label,
    onClick: () => setFontFamily(o.value),
  }))
  if (!own || items.some((o) => o.label === own)) return items
  return [{ label: own, selected: marked, onClick: () => {} }, ...items]
}

/** @returns {{ key: import('../../engine/borders').BorderPreset, label: string, icon: string }[]} */
export function borderPresets() {
  return [
    { key: 'all', label: __('All borders'), icon: 'lucide-grid-2x2' },
    { key: 'outside', label: __('Outside borders'), icon: 'lucide-square' },
    { key: 'inner', label: __('Inner borders'), icon: 'lucide-grid-2x2-plus' },
    { key: 'top', label: __('Top border'), icon: 'lucide-panel-top' },
    { key: 'bottom', label: __('Bottom border'), icon: 'lucide-panel-bottom' },
    { key: 'left', label: __('Left border'), icon: 'lucide-panel-left' },
    { key: 'right', label: __('Right border'), icon: 'lucide-panel-right' },
    { key: 'none', label: __('No border'), icon: 'lucide-square-dashed' },
  ]
}

/** @returns {Record<import('../../engine/borders').BorderStyle, string>} */
export function borderStyleLabels() {
  return {
    thin: __('Thin'),
    medium: __('Medium'),
    thick: __('Thick'),
    dashed: __('Dashed'),
    dotted: __('Dotted'),
  }
}

export function buildBorderOptions({ applyBorder, borderStyle, setBorderStyle }) {
  const styleLabels = borderStyleLabels()
  const presets = new Map(borderPresets().map((preset) => [preset.key, preset]))
  const item = (key, extra = {}) => {
    const preset = presets.get(key)
    return { label: preset.label, icon: preset.icon, onClick: () => applyBorder(key), ...extra }
  }
  return [
    {
      group: 'Apply to selection',
      options: [item('all'), item('outside'), item('inner')],
    },
    {
      group: 'Single side',
      options: [item('top'), item('bottom'), item('left'), item('right')],
    },
    {
      group: 'Line',
      hideLabel: true,
      options: [
        {
          label: __('Line style'),
          icon: 'lucide-ruler',
          submenu: BORDER_STYLES.map((style) => ({
            label: styleLabels[style],
            selected: style === borderStyle,
            onClick: (event) => {
              event.preventDefault()
              setBorderStyle(style)
            },
          })),
        },
      ],
    },
    {
      group: 'Remove',
      options: [item('none', { theme: 'red' })],
    },
  ]
}
