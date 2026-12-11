import { translate as __ } from '@/platform/translation'

import { BORDER_STYLES } from '../../engine/borders.js'

export function buildAlignOptions({ setAlign, setValign }) {
  return [
    {
      group: 'Horizontal',
      options: [
        { label: 'Left', icon: 'lucide-align-left', onClick: () => setAlign('left') },
        { label: 'Center', icon: 'lucide-align-center', onClick: () => setAlign('center') },
        { label: 'Right', icon: 'lucide-align-right', onClick: () => setAlign('right') },
      ],
    },
    {
      group: 'Vertical',
      options: [
        { label: 'Top', icon: 'lucide-arrow-up', onClick: () => setValign('top') },
        { label: 'Middle', icon: 'lucide-minus', onClick: () => setValign('middle') },
        { label: 'Bottom', icon: 'lucide-arrow-down', onClick: () => setValign('bottom') },
      ],
    },
  ]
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
