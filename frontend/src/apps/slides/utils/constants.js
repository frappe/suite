const selectionColor = '#3B82F6'
const lockColor = `${selectionColor}99`
const guideColor = '#C026D3'
const portColor = '#D946EF'
const handleIconColor = '#4b5563'

const MAX_BORDER_RADIUS = 50

const defaultBorderColor = '#d2d2d2ff'
const defaultShadowColor = '#7C7C7CFF'

const labelClasses = 'select-none font-text text-base text-ink-gray-5'
const chevronClasses = 'lucide-chevron-down ml-auto size-4 shrink-0 text-ink-gray-4'
const selectValueClasses = 'block text-right font-text text-base text-ink-gray-7'

/** @returns {import('vue').CSSProperties} */
const getHandleBaseStyles = (scale) => ({
  position: 'absolute',
  zIndex: 9999,
  backgroundColor: '#ffffff',
  border: `${1 / scale}px solid ${selectionColor}`,
  boxShadow: `0 ${1 / scale}px ${2 / scale}px rgba(0, 0, 0, 0.16)`,
  boxSizing: 'border-box',
})

const STEM_GAP = 10

/**
 * @returns {{
 *   handle: import('vue').CSSProperties
 *   stem: import('vue').CSSProperties
 *   icon: import('vue').CSSProperties
 * }}
 */
const getStemHandleStyles = (scale, color = selectionColor) => {
  const size = 20 / scale
  const gap = STEM_GAP / scale
  const stemWidth = 1 / scale
  const iconSize = 12 / scale

  return {
    handle: {
      ...getHandleBaseStyles(scale),
      border: `${stemWidth}px solid ${color}`,
      borderRadius: '50%',
      left: `calc(50% - ${size / 2}px)`,
      top: `${-(size + gap)}px`,
      width: `${size}px`,
      height: `${size}px`,
    },
    stem: {
      position: 'absolute',
      top: '100%',
      left: `calc(50% - ${stemWidth / 2}px)`,
      width: `${stemWidth}px`,
      height: `${gap}px`,
      backgroundColor: color,
      pointerEvents: 'none',
    },
    icon: {
      width: `${iconSize}px`,
      height: `${iconSize}px`,
      color: handleIconColor,
    },
  }
}

const allowedImageFileTypes = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/svg+xml',
]

export {
  allowedImageFileTypes,
  selectionColor,
  lockColor,
  guideColor,
  portColor,
  MAX_BORDER_RADIUS,
  defaultBorderColor,
  defaultShadowColor,
  labelClasses,
  chevronClasses,
  selectValueClasses,
  getHandleBaseStyles,
  getStemHandleStyles,
}
