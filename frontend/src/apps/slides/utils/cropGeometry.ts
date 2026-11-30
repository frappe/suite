export interface CropRect {
  x: number
  y: number
  width: number
  height: number
}

export interface Size {
  width: number
  height: number
}

export interface Point {
  x: number
  y: number
}

const FULL_RECT: CropRect = { x: 0, y: 0, width: 1, height: 1 }

export const isFullRect = (crop: CropRect) =>
  Math.abs(crop.x) < 1e-9 &&
  Math.abs(crop.y) < 1e-9 &&
  Math.abs(crop.width - 1) < 1e-9 &&
  Math.abs(crop.height - 1) < 1e-9

export const getBorderInset = (element: { borderStyle?: string; borderWidth?: number }) => {
  if (!element.borderStyle || element.borderStyle == 'none') return 0
  return element.borderWidth || 0
}

const isUsableAspect = (aspect: number) => Number.isFinite(aspect) && aspect > 0

export const getCoverCrop = (naturalAspect: number, frameAspect: number): CropRect => {
  if (!isUsableAspect(naturalAspect) || !isUsableAspect(frameAspect)) return { ...FULL_RECT }
  if (naturalAspect > frameAspect) {
    const width = frameAspect / naturalAspect
    return { x: (1 - width) / 2, y: 0, width, height: 1 }
  }
  const height = naturalAspect / frameAspect
  return { x: 0, y: (1 - height) / 2, width: 1, height }
}

export const getCroppedImageBox = (crop: CropRect | null | undefined, frame: Size) => {
  const { x, y, width, height } = crop ?? FULL_RECT

  const imgWidth = frame.width / width
  const imgHeight = frame.height / height

  return {
    left: -x * imgWidth || 0,
    top: -y * imgHeight || 0,
    width: imgWidth,
    height: imgHeight,
  }
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

export const panCrop = (crop: CropRect, localDelta: Point, frame: Size): CropRect => {
  const { x, y, width, height } = crop

  return {
    x: clamp(x - (localDelta.x * width) / frame.width, 0, 1 - width),
    y: clamp(y - (localDelta.y * height) / frame.height, 0, 1 - height),
    width,
    height,
  }
}

const GRAB_SIGN = new Map<string, Point>([
  ['left', { x: -1, y: 0 }],
  ['right', { x: 1, y: 0 }],
  ['top', { x: 0, y: -1 }],
  ['bottom', { x: 0, y: 1 }],
  ['top-left', { x: -1, y: -1 }],
  ['top-right', { x: 1, y: -1 }],
  ['bottom-left', { x: -1, y: 1 }],
  ['bottom-right', { x: 1, y: 1 }],
])

const dragCropEdge = (
  offset: number,
  size: number,
  frameSize: number,
  grab: number,
  delta: number,
  minFrame: number,
) => {
  if (!grab) return { offset, size, delta: 0 }

  const imageSize = frameSize / size
  const shrinkLimit = Math.max(0, frameSize - minFrame)

  if (grab < 0) {
    const clamped = clamp(delta, Math.min(0, -offset * imageSize), shrinkLimit)
    return {
      offset: offset + clamped / imageSize,
      size: size - clamped / imageSize,
      delta: clamped,
    }
  }

  const clamped = clamp(delta, -shrinkLimit, Math.max(0, (1 - offset - size) * imageSize))
  return { offset, size: size + clamped / imageSize, delta: clamped }
}

export const resizeCrop = (
  crop: CropRect,
  frame: Size,
  handle: string,
  localEdgeDelta: Point,
  minFrame: Size,
) => {
  const grab = GRAB_SIGN.get(handle)
  if (!grab) throw new Error(`Unknown crop handle: ${handle}`)

  const xAxis = dragCropEdge(
    crop.x,
    crop.width,
    frame.width,
    grab.x,
    localEdgeDelta.x,
    minFrame.width,
  )
  const yAxis = dragCropEdge(
    crop.y,
    crop.height,
    frame.height,
    grab.y,
    localEdgeDelta.y,
    minFrame.height,
  )

  return {
    crop: { x: xAxis.offset, y: yAxis.offset, width: xAxis.size, height: yAxis.size },
    localEdgeDelta: { x: xAxis.delta, y: yAxis.delta },
  }
}
